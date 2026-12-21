"""Extract uploaded documents and store their chunks through the shared RAG store."""

import asyncio
import hashlib
import io
import json
import os
import re
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

from fastapi import UploadFile

from app import ocr
from app.config import (
    MAX_CHUNK_SIZE_CHARS, MAX_EXTRACTION_CHARS_PER_PAGE, MAX_FILE_SIZE_BYTES, MAX_PAGES_PER_DOCUMENT,
    MAX_TOTAL_EXTRACTION_CHARS, SUPPORTED_EXTENSIONS,
)
from app.rag.contracts import CoverageReport
from app.services.embedding_service import get_embedding_service
from app.services.rag_storage import DocumentChunk, get_data_dir, get_rag_storage_instance, sync_directory


class DocumentInputError(ValueError):
    """A file problem with a safe, actionable message for the uploader."""


def _coverage(kind, count, extracted, unsupported, limitations):
    used = set(extracted) | set(unsupported)
    return CoverageReport(
        unit_type=kind, unit_count=count, extracted_units=tuple(extracted),
        unsupported_units=tuple(unsupported), empty_units=tuple(i for i in range(count) if i not in used),
        limitations=tuple(dict.fromkeys(limitations)),
    ).model_dump(mode="json")


class DocumentService:
    def __init__(self, storage=None, upload_dir=None, embedding_service=None):
        self.storage = storage if storage is not None else get_rag_storage_instance()
        self.embedding_service = embedding_service or get_embedding_service()
        self.upload_dir = Path(upload_dir or get_data_dir() / "uploads")
        self.chunk_size = MAX_CHUNK_SIZE_CHARS
        self.chunk_overlap = self.chunk_size // 5

    def _file_path(self, document_id: str, user_id: str) -> Path:
        # Hash both identifiers: neither user claims nor URL parameters become paths.
        owner = hashlib.sha256(user_id.encode()).hexdigest()
        name = hashlib.sha256(document_id.encode()).hexdigest()
        return self.upload_dir / owner / name

    def _coverage_path(self, document_id: str, user_id: str) -> Path:
        path = self._file_path(document_id, user_id)
        return path.with_name(path.name + ".coverage.json")

    def _read_coverage(self, document_id: str, user_id: str) -> dict[str, Any] | None:
        path = self._coverage_path(document_id, user_id)
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        return data if isinstance(data, dict) and isinstance(data.get("unit_type"), str) else None

    async def get_document_coverage(self, document_id: str, user_id: str) -> dict[str, Any] | None:
        return self._read_coverage(document_id, user_id)

    async def process_document(self, file: UploadFile, user_id: str) -> str:
        filename = Path((file.filename or "document").replace("\\", "/")).name
        data = await file.read()
        self._validate_file(filename, data)
        text, coverage = await asyncio.to_thread(self._extract_content, data, filename)
        if not text.strip():
            warnings = [note for note in coverage.get("limitations", []) if "OCR" in note]
            if warnings:
                raise DocumentInputError("No readable text found. " + " ".join(warnings))
            raise DocumentInputError("No readable text found. Add text or run OCR on scanned pages.")
        if len(text) > MAX_TOTAL_EXTRACTION_CHARS:
            raise DocumentInputError("Document contains too much text. Please split it into smaller files.")
        texts = self._chunk_text(text)
        embeddings = await asyncio.to_thread(self.embedding_service.batch_generate_embeddings, texts)
        document_id = str(uuid.uuid4())
        chunks = [
            DocumentChunk(
                content=content, embedding=embeddings[index], document_id=document_id,
                filename=filename, chunk_index=index, total_chunks=len(texts),
                content_type="document", user_id=user_id,
            )
            for index, content in enumerate(texts)
        ]
        path = self._file_path(document_id, user_id)
        coverage_path = self._coverage_path(document_id, user_id)

        def remove_files():
            path.unlink(missing_ok=True)
            coverage_path.unlink(missing_ok=True)

        def save_original():
            path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            try:
                for target, payload in (
                    (path, data),
                    (coverage_path, json.dumps(coverage, ensure_ascii=False).encode("utf-8")),
                ):
                    descriptor = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                    with os.fdopen(descriptor, "wb") as stream:
                        stream.write(payload)
                        stream.flush()
                        os.fsync(stream.fileno())
                sync_directory(path.parent)
                sync_directory(self.upload_dir)
            except OSError:
                remove_files()
                raise

        await asyncio.to_thread(save_original)
        try:
            await self.storage.add_chunks(chunks, user_id)
        except Exception:
            # A lost acknowledgement can follow a committed write. Preserve the
            # original unless we can establish that no index entry exists.
            if not await self.get_document_chunk_count(document_id, user_id):
                await asyncio.to_thread(remove_files)
            raise
        return document_id

    def _validate_file(self, filename: str, data: bytes) -> None:
        if Path(filename).suffix.lower().lstrip(".") not in SUPPORTED_EXTENSIONS:
            raise ValueError("Unsupported file type")
        if not data:
            raise DocumentInputError("File is empty. Choose a file with readable text.")
        if len(data) > MAX_FILE_SIZE_BYTES:
            raise ValueError("File exceeds the upload size limit")

    def _extract_content(self, data: bytes, filename: str) -> tuple[str, dict[str, Any]]:
        extension = Path(filename).suffix.lower()
        if extension in (".txt", ".md"):
            if b"\x00" in data:
                raise DocumentInputError("Export this file as UTF-8 text and try again.")
            try:
                text = data.decode("utf-8-sig")
            except UnicodeDecodeError:
                raise DocumentInputError("Export this file as UTF-8 text and try again.") from None
            return text, _coverage("document", 1, [0] if text.strip() else [], [], [])
        if extension == ".rtf":
            from striprtf.striprtf import rtf_to_text
            text = rtf_to_text(data.decode("latin-1"))
            return text, _coverage("document", 1, [0] if text.strip() else [], [], [])
        if extension == ".pdf":
            return self._extract_pdf(data)
        if extension in (".png", ".jpg", ".jpeg"):
            return self._extract_image(data, extension.lstrip("."))
        # Check expanded archive sizes before loading Office documents.
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if sum(info.file_size for info in archive.infolist()) > 100 * 1024 * 1024:
                raise DocumentInputError("Expanded Office document exceeds the size limit. Split it into smaller files.")
            if extension == ".pptx":
                slides = sorted(
                    (name for name in archive.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", name)),
                    key=lambda name: int(re.search(r"slide(\d+)\.xml", name).group(1)),
                )
                if len(slides) > MAX_PAGES_PER_DOCUMENT:
                    raise DocumentInputError("Presentation exceeds the slide limit. Split it into smaller files.")
                namespace = {"a": "http://schemas.openxmlformats.org/drawingml/2006/main"}
                text = "\n\n".join(
                    " ".join(node.text or "" for node in ElementTree.fromstring(archive.read(name)).findall(".//a:t", namespace))
                    for name in slides
                )
                return text, _coverage("document", 1, [0] if text.strip() else [], [], [])
        from docx import Document
        document = Document(io.BytesIO(data))
        paragraphs = [paragraph.text for paragraph in document.paragraphs]
        paragraphs.extend(" | ".join(cell.text for cell in row.cells) for table in document.tables for row in table.rows)
        text = "\n\n".join(paragraphs)
        return text, _coverage("document", 1, [0] if text.strip() else [], [], [])

    def _extract_image(self, data: bytes, extension: str) -> tuple[str, dict[str, Any]]:
        try:
            prepared = ocr.prepare_image(data, extension)
        except ValueError as exc:
            raise DocumentInputError(str(exc)) from None
        result = ocr.recognize(prepared.data)
        if not result.blocks:
            coverage = _coverage("document", 1, [], [0], [ocr.failure_note(result.failure, "The image")])
            return "", coverage
        text = "\n\n".join(block.text for block in result.blocks)
        if len(text) > MAX_EXTRACTION_CHARS_PER_PAGE:
            raise DocumentInputError("Image contains too much text. Please split it into smaller files.")
        return text, _coverage("document", 1, [0], [], [ocr.extracted_image_note()])

    def _extract_pdf(self, data: bytes) -> tuple[str, dict[str, Any]]:
        import fitz
        try:
            document = fitz.open(stream=data, filetype="pdf")
        except (fitz.FileDataError, fitz.EmptyFileError, fitz.mupdf.FzErrorBase) as exc:
            raise DocumentInputError("Could not read this PDF document.") from exc
        with document:
            if document.needs_pass:
                raise DocumentInputError("Encrypted PDFs are unsupported.")
            if document.page_count > MAX_PAGES_PER_DOCUMENT:
                raise DocumentInputError("PDF exceeds the page limit. Split it into smaller files.")
            parts, extracted, unsupported, limitations = [], [], [], []
            total = 0
            ocr_pages = 0
            for index, page in enumerate(document):
                text = page.get_text()
                if text.strip():
                    total += len(text)
                    if total > MAX_TOTAL_EXTRACTION_CHARS:
                        raise DocumentInputError("PDF contains too much text. Please split it into smaller files.")
                    parts.append(text)
                    extracted.append(index)
                    try:
                        visuals = bool(page.get_image_info()) or bool(page.get_drawings())
                    except Exception:
                        visuals = False
                    if visuals:
                        unsupported.append(index)
                        limitations.append(
                            f"Page {index + 1} includes images or vector visuals that could not be read; "
                            "only embedded text was extracted."
                        )
                    continue
                try:
                    images = bool(page.get_image_info())
                    drawings = False if images else bool(page.get_drawings())
                except Exception:
                    images, drawings = False, False
                if images or drawings:
                    result = ocr.recognize_pdf_page(page)
                    if result.blocks:
                        page_text = "\n\n".join(block.text for block in result.blocks)
                        if len(page_text) > MAX_EXTRACTION_CHARS_PER_PAGE:
                            raise DocumentInputError(
                                "PDF page exceeds the text extraction limit. Split it into smaller files."
                            )
                        total += len(page_text)
                        if total > MAX_TOTAL_EXTRACTION_CHARS:
                            raise DocumentInputError("PDF contains too much text. Please split it into smaller files.")
                        parts.append(page_text)
                        extracted.append(index)
                        ocr_pages += 1
                    else:
                        parts.append("")
                        unsupported.append(index)
                        limitations.append(ocr.failure_note(result.failure, f"Page {index + 1}"))
                else:
                    parts.append("")
            if ocr_pages:
                limitations.append(ocr.extracted_note(ocr_pages))
            coverage = _coverage("page", document.page_count, extracted, unsupported, limitations)
            return "\n\n".join(parts), coverage

    def _chunk_text(self, text: str) -> list[str]:
        if not text.strip():
            return []
        step = max(1, self.chunk_size - self.chunk_overlap)
        chunks = []
        for start in range(0, len(text), step):
            chunk = text[start:start + self.chunk_size].strip()
            if chunk:
                chunks.append(chunk)
            if start + self.chunk_size >= len(text):
                break
        return chunks

    async def list_documents(self, user_id: str) -> list[dict[str, Any]]:
        documents = {}
        for chunk in await self.storage.get_chunks(user_id):
            if chunk.document_id not in documents:
                path = self._file_path(chunk.document_id, user_id)
                try:
                    stat = path.stat()
                except FileNotFoundError:
                    stat = None
                coverage = self._read_coverage(chunk.document_id, user_id)
                if stat is None:
                    status, error = "partial", "Original file unavailable. Upload the document again."
                elif coverage and (coverage.get("unsupported_units") or coverage.get("limitations")):
                    status, error = "partial", None
                else:
                    status, error = "ready", None
                documents[chunk.document_id] = {
                    "id": chunk.document_id, "filename": chunk.filename,
                    "status": status, "error": error, "coverage": coverage,
                    "chunks": 0, "highlights": 0,
                    "size": stat.st_size if stat else 0,
                    "created_at": datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat() if stat else None,
                }
            document = documents[chunk.document_id]
            if chunk.content_type == "document":
                document["chunks"] += 1
            else:
                document["highlights"] += 1
        return list(documents.values())

    async def get_document_chunk_count(self, document_id: str, user_id: str) -> int:
        return sum(chunk.document_id == document_id for chunk in await self.storage.get_chunks(user_id))

    async def get_document_file(self, document_id: str, user_id: str) -> tuple[Path, str]:
        chunks = await self.storage.get_chunks(user_id)
        chunk = next((chunk for chunk in chunks if chunk.document_id == document_id), None)
        if chunk is None:
            raise FileNotFoundError("Document not found")
        path = self._file_path(document_id, user_id)
        if not path.is_file():
            raise FileNotFoundError("Original file unavailable; please upload this document again")
        return path, chunk.filename

    async def delete_document(self, document_id: str, user_id: str) -> None:
        removed = await self.storage.remove_document_chunks(document_id, user_id)
        path = self._file_path(document_id, user_id)
        coverage_path = self._coverage_path(document_id, user_id)
        # Retry a previous deletion that removed the index but failed to unlink.
        if not removed and not path.is_file() and not coverage_path.is_file():
            raise FileNotFoundError("Document not found")
        if path.parent.exists():
            path.unlink(missing_ok=True)
            coverage_path.unlink(missing_ok=True)
            sync_directory(path.parent)
