"""Extract uploaded documents and store their chunks through the shared RAG store."""

import asyncio
import hashlib
import io
import re
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

from fastapi import UploadFile

from app.config import (
    MAX_CHUNK_SIZE_CHARS, MAX_FILE_SIZE_BYTES, MAX_PAGES_PER_DOCUMENT,
    MAX_TOTAL_EXTRACTION_CHARS, SUPPORTED_EXTENSIONS,
)
from app.services.embedding_service import get_embedding_service
from app.services.rag_storage import DocumentChunk, get_rag_storage_instance


class DocumentService:
    def __init__(self, storage=None, upload_dir=None, embedding_service=None):
        self.storage = storage if storage is not None else get_rag_storage_instance()
        self.embedding_service = embedding_service or get_embedding_service()
        self.upload_dir = Path(upload_dir or Path(__file__).resolve().parents[2] / "data/uploads")
        self.chunk_size = MAX_CHUNK_SIZE_CHARS
        self.chunk_overlap = self.chunk_size // 5

    def _file_path(self, document_id: str, user_id: str) -> Path:
        # Hash both identifiers: neither user claims nor URL parameters become paths.
        owner = hashlib.sha256(user_id.encode()).hexdigest()
        name = hashlib.sha256(document_id.encode()).hexdigest()
        return self.upload_dir / owner / name

    async def process_document(self, file: UploadFile, user_id: str) -> str:
        filename = Path((file.filename or "document").replace("\\", "/")).name
        data = await file.read()
        self._validate_file(filename, data)
        text = await asyncio.to_thread(self._extract_text, data, filename)
        if not text.strip():
            raise ValueError("No text could be extracted. Scanned PDFs require OCR.")
        if len(text) > MAX_TOTAL_EXTRACTION_CHARS:
            raise ValueError("Document contains too much text. Please split it into smaller files.")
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
        def save_original():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        await asyncio.to_thread(save_original)
        try:
            await self.storage.add_chunks(chunks, user_id)
        except Exception:
            path.unlink(missing_ok=True)
            raise
        return document_id

    def _validate_file(self, filename: str, data: bytes) -> None:
        if Path(filename).suffix.lower().lstrip(".") not in SUPPORTED_EXTENSIONS:
            raise ValueError("Unsupported file type")
        if not data:
            raise ValueError("File is empty")
        if len(data) > MAX_FILE_SIZE_BYTES:
            raise ValueError("File exceeds the upload size limit")

    def _extract_text(self, data: bytes, filename: str) -> str:
        extension = Path(filename).suffix.lower()
        if extension in (".txt", ".md"):
            return data.decode("utf-8-sig", errors="replace")
        if extension == ".rtf":
            from striprtf.striprtf import rtf_to_text
            return rtf_to_text(data.decode("latin-1"))
        if extension == ".pdf":
            import fitz
            with fitz.open(stream=data, filetype="pdf") as document:
                if document.page_count > MAX_PAGES_PER_DOCUMENT:
                    raise ValueError("PDF exceeds the page limit")
                parts = []
                total = 0
                for page in document:
                    text = page.get_text()
                    total += len(text)
                    if total > MAX_TOTAL_EXTRACTION_CHARS:
                        raise ValueError("PDF contains too much text. Please split it into smaller files.")
                    parts.append(text)
                return "\n\n".join(parts)
        # Check expanded archive sizes before loading Office documents.
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if sum(info.file_size for info in archive.infolist()) > 100 * 1024 * 1024:
                raise ValueError("Expanded Office document exceeds the size limit")
            if extension == ".pptx":
                slides = sorted(
                    (name for name in archive.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", name)),
                    key=lambda name: int(re.search(r"slide(\d+)\.xml", name).group(1)),
                )
                if len(slides) > MAX_PAGES_PER_DOCUMENT:
                    raise ValueError("Presentation exceeds the slide limit")
                namespace = {"a": "http://schemas.openxmlformats.org/drawingml/2006/main"}
                return "\n\n".join(
                    " ".join(node.text or "" for node in ElementTree.fromstring(archive.read(name)).findall(".//a:t", namespace))
                    for name in slides
                )
        from docx import Document
        document = Document(io.BytesIO(data))
        paragraphs = [paragraph.text for paragraph in document.paragraphs]
        paragraphs.extend(" | ".join(cell.text for cell in row.cells) for table in document.tables for row in table.rows)
        return "\n\n".join(paragraphs)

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
                stat = path.stat() if path.exists() else None
                documents[chunk.document_id] = {
                    "id": chunk.document_id, "filename": chunk.filename, "status": "ready",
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
        if not removed:
            raise FileNotFoundError("Document not found")
        self._file_path(document_id, user_id).unlink(missing_ok=True)
