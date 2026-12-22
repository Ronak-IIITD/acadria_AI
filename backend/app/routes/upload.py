import asyncio
from datetime import datetime, timezone
from io import BytesIO
import json
import mimetypes
from urllib.parse import urlsplit
import uuid
from weakref import WeakValueDictionary
import os
import time
import logging
from typing import List
from fastapi import APIRouter, UploadFile, File, HTTPException, Depends, Request, Response
from starlette.datastructures import Headers
from app.services.web_fetch import validate_url
from app.services.web_snapshot import download_text
from app.services.document_service import DocumentInputError, DocumentService
from app.middleware.auth import get_current_user
from app.middleware.rate_limit import MAX_UPLOAD_BATCH_BYTES, MAX_UPLOAD_BATCH_MB, enforce_account_limit
from app.models.schemas import DocumentResponse, DocumentStatus
from app.rag.errors import RuntimeUnavailable, StorageUnavailable
from app.config import (
    MAX_FILE_SIZE_BYTES,
    MAX_FILES_PER_REQUEST,
    MAX_FILE_SIZE_MB,
    MAX_DOCUMENTS_PER_USER,
    SUPPORTED_EXTENSIONS,
    SUPPORTED_FILE_TYPES,
    FILE_SIGNATURES,
)

logger = logging.getLogger(__name__)

router = APIRouter()
document_service = DocumentService()

MAX_CONCURRENT_UPLOADS = int(os.getenv("MAX_CONCURRENT_UPLOADS", "4"))
_active_uploads: set[str] = set()
PROGRESS_TTL_SECONDS = 600
MAX_PROGRESS_RECORDS = 512
upload_progress: dict[str, tuple[float, dict]] = {}


def _expire_progress() -> None:
    cutoff = time.monotonic() - PROGRESS_TTL_SECONDS
    for key, (created, _) in list(upload_progress.items()):
        if created > cutoff:
            break
        upload_progress.pop(key)


async def _upload_slot(current_user: dict = Depends(get_current_user)):
    owner = current_user["uid"]
    if owner in _active_uploads or len(_active_uploads) >= MAX_CONCURRENT_UPLOADS:
        raise HTTPException(429, detail="Uploads are busy. Retry in a few seconds.",
                            headers={"Retry-After": "5"})
    _active_uploads.add(owner)
    try:
        yield
    finally:
        _active_uploads.discard(owner)


def _v2_runtime():
    """Only import/construct V2 when explicitly enabled, so flag-off stays unchanged."""
    from app import config
    if not config.RAG_V2_ENABLED:
        return None
    from app.rag.runtime import get_runtime
    return get_runtime()


def _v2_status(state: str) -> DocumentStatus:
    return {
        "ready": DocumentStatus.READY, "partial": DocumentStatus.PARTIAL,
        "failed": DocumentStatus.FAILED, "deleted": DocumentStatus.DELETED,
    }.get(state, DocumentStatus.PROCESSING)


def _v2_response(source) -> DocumentResponse:
    return DocumentResponse(
        id=source.document_id, filename=source.metadata.filename,
        status=_v2_status(source.state), chunks=source.chunk_count, highlights=0,
        size=source.metadata.byte_size, created_at=source.created_at.isoformat(),
        error="Indexing failed" if source.state == "failed" else None,
        state=source.state, source_version=source.active_version or source.desired_version,
        coverage=source.coverage.model_dump() if source.coverage else None,
    )


def validate_file_signature(file: UploadFile) -> None:
    """
    Validate file magic bytes/signature to prevent MIME/type spoofing.
    Reads only the first few bytes (no need to read entire file).
    """
    # Read first 8 bytes for signature check
    initial_bytes = file.file.read(8)
    file.file.seek(0)  # Reset cursor

    file_extension = file.filename.split(".")[-1].lower() if file.filename else ""

    if file_extension in FILE_SIGNATURES:
        expected_sig = FILE_SIGNATURES[file_extension]
        if initial_bytes[: len(expected_sig)] != expected_sig:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid {file_extension.upper()} file signature. File may be corrupted or mislabeled.",
            )


def validate_file(file: UploadFile) -> None:
    """
    Comprehensive file validation including:
    - Filename presence
    - Extension validation
    - MIME type validation
    - File size enforcement during streaming
    - File signature/magic bytes check
    """
    if not file.filename:
        raise HTTPException(status_code=400, detail="Filename is required")

    file_extension = file.filename.split(".")[-1].lower()
    if file_extension not in SUPPORTED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type: .{file_extension}. Supported types: {', '.join(SUPPORTED_EXTENSIONS)}",
        )

    # Validate MIME type if available
    if file.content_type and file.content_type not in SUPPORTED_FILE_TYPES:
        logger.warning("MIME mismatch for supported file extension %s", file_extension)
        # Note: We allow the extension-based check to pass but log the mismatch

    # Validate file signature to prevent spoofing
    try:
        validate_file_signature(file)
    except HTTPException:
        raise
    except OSError:
        raise HTTPException(400, detail="Could not read the uploaded file.") from None


async def _upload_runtime(user_id: str, count: int):
    try:
        runtime = _v2_runtime()
        existing = await (runtime or document_service).list_documents(user_id)
    except (RuntimeUnavailable, StorageUnavailable):
        raise HTTPException(503, "Document indexing is unavailable.") from None
    if len(existing) + count > MAX_DOCUMENTS_PER_USER:
        raise HTTPException(400, f"Maximum {MAX_DOCUMENTS_PER_USER} documents per user")
    return runtime


@router.post("/upload/web", dependencies=[Depends(enforce_account_limit), Depends(_upload_slot)])
async def import_web(request: Request, response: Response, current_user: dict = Depends(get_current_user)):
    if request.headers.get("content-type", "").partition(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "Send a JSON web request.")
    body = bytearray()
    async for part in request.stream():
        if len(body) + len(part) > 8192:
            raise HTTPException(413, "Web request too large.")
        body.extend(part)
    try:
        payload = json.loads(body)
        if not isinstance(payload, dict) or payload.keys() != {"url"} or not isinstance(payload["url"], str):
            raise ValueError
        url = validate_url(payload["url"])
    except (ValueError, RecursionError):
        raise HTTPException(422, "Use a public HTTPS page without credentials, query or fragment.") from None

    owner = current_user["uid"]
    runtime = await _upload_runtime(owner, 1)
    try:
        text = await download_text(url)
    except TimeoutError:
        raise HTTPException(504, "Page took too long to load. Try pasting the text.") from None
    except OSError:
        raise HTTPException(503, "Web import is unavailable. Try pasting the text.") from None
    except ValueError as error:
        raise HTTPException(422, str(error)) from None

    timestamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
    snapshot = f"Source: {url}\nRetrieved (UTC): {timestamp}\nStatic text snapshot; dynamic content and media omitted.\n\n{text}".encode()
    if len(snapshot) > min(MAX_FILE_SIZE_BYTES, MAX_UPLOAD_BATCH_BYTES):
        raise HTTPException(413, "Page exceeds the upload limit.")
    name = f"Web - {urlsplit(url).hostname[:180]} - {uuid.uuid4().hex[:8]}.txt"
    file = UploadFile(BytesIO(snapshot), filename=name, size=len(snapshot), headers=Headers({"content-type": "text/plain"}))
    batch = await _store_documents([file], owner, runtime, {})
    response.headers["Cache-Control"] = "private, no-store"
    return {**batch["documents"][0], "size": len(snapshot)}


@router.post("/upload", dependencies=[Depends(enforce_account_limit), Depends(_upload_slot)])
async def upload_documents(
    files: List[UploadFile] = File(...), current_user: dict = Depends(get_current_user)
):
    user_id = current_user["uid"]
    if len(files) > MAX_FILES_PER_REQUEST:
        raise HTTPException(status_code=400, detail=f"Maximum {MAX_FILES_PER_REQUEST} files per request")
    # Starlette counts bytes written to each spooled file. Validate the whole
    # batch before contacting providers, without copying originals into memory.
    if any(file.size is None or file.size > MAX_FILE_SIZE_BYTES for file in files):
        raise HTTPException(413, detail=f"Maximum file size is {MAX_FILE_SIZE_MB} MB.")
    if sum(file.size for file in files) > MAX_UPLOAD_BATCH_BYTES:
        raise HTTPException(413, detail=f"Maximum total upload size is {MAX_UPLOAD_BATCH_MB} MB.")
    invalid = {}
    for index, file in enumerate(files):
        try:
            validate_file(file)
        except HTTPException as exc:
            if exc.status_code != 400:
                raise
            invalid[index] = exc.detail
    if invalid and len(invalid) == len(files):
        raise HTTPException(400, detail=invalid[0])
    runtime = await _upload_runtime(user_id, len(files) - len(invalid))
    return await _store_documents(files, user_id, runtime, invalid)


async def _store_documents(files, user_id, runtime, invalid):
    results = []
    storage_failures = 0
    batch_id = str(uuid.uuid4())
    progress = {"user_id": user_id, "total": len(files), "current": 0, "status": "processing"}
    _expire_progress()
    while len(upload_progress) >= MAX_PROGRESS_RECORDS:
        upload_progress.pop(next(iter(upload_progress)))
    upload_progress[batch_id] = (time.monotonic(), progress)
    for index, file in enumerate(files):
        filename = file.filename
        progress.update(current=index + 1, filename=filename, status="processing")
        try:
            if index in invalid:
                results.append({
                    "filename": filename, "document_id": None, "status": "error",
                    "error": invalid[index],
                })
                continue
            if runtime is not None:
                try:
                    source = await runtime.ingest_document(
                        user_id, filename, file.content_type, await file.read(),
                    )
                except StorageUnavailable:
                    storage_failures += 1
                    results.append({
                        "filename": filename, "document_id": None, "status": "error",
                        "error": "Document indexing is temporarily unavailable. Check your materials before retrying.",
                    })
                    continue
                failed = source.state == "failed"
                results.append({
                    "filename": filename, "document_id": source.document_id,
                    "status": "error" if failed else "success",
                    "chunks": source.chunk_count, "document_status": _v2_status(source.state).value,
                    "source_version": source.active_version or source.desired_version,
                    "state": source.state,
                    "coverage": source.coverage.model_dump() if source.coverage else None,
                    **({"error": "Indexing failed. The original was retained for retry."} if failed else {}),
                })
                continue
            document_id = await document_service.process_document(file=file, user_id=user_id)
            coverage = await document_service.get_document_coverage(document_id, user_id)
            partial = bool(coverage and (coverage.get("unsupported_units") or coverage.get("limitations")))
            results.append({
                "filename": filename, "document_id": document_id, "status": "success",
                "chunks": await document_service.get_document_chunk_count(document_id, user_id),
                "document_status": "partial" if partial else "ready",
                "coverage": coverage,
            })
        except HTTPException:
            progress["status"] = "error"
            raise
        except DocumentInputError as error:
            results.append({
                "filename": filename, "document_id": None, "status": "error", "error": str(error),
            })
        except Exception as error:
            logger.warning("Upload processing failed (%s)", type(error).__name__)
            results.append({
                "filename": filename, "document_id": None, "status": "error",
                "error": "Could not index this file. Check for readable text or split large documents.",
            })
        finally:
            await file.close()
    if storage_failures == len(files):
        progress["status"] = "error"
        raise HTTPException(status_code=503, detail="Document indexing is temporarily unavailable.")
    progress["status"] = "finished"
    successful = sum(result["status"] == "success" for result in results)
    return {
        "documents": results, "total": len(results), "successful": successful,
        "failed": len(results) - successful, "batch_id": batch_id,
    }


@router.get("/upload/progress/{batch_id}")
async def get_upload_progress(
    batch_id: str, current_user: dict = Depends(get_current_user)
):
    """Get progress for a batch upload"""
    _expire_progress()
    if batch_id in upload_progress:
        _, progress = upload_progress[batch_id]
        # Check ownership - user_id is now stored in progress payload
        if progress.get("user_id") == current_user["uid"]:
            return progress
    return {"status": "not_found"}


# Serialize source deletion with Studio commits on the supported single-worker deployment.
_source_gates: WeakValueDictionary[str, asyncio.Lock] = WeakValueDictionary()


def source_gate(uid: str) -> asyncio.Lock:
    return _source_gates.setdefault(uid, asyncio.Lock())


@router.delete("/documents/{document_id}")
async def delete_document(
    document_id: str, current_user: dict = Depends(get_current_user)
):
    """Delete a specific document from the vector store"""
    async with source_gate(current_user["uid"]):
        return await _delete_document(document_id, current_user)


async def _delete_document(document_id: str, current_user: dict):
    try:
        runtime = _v2_runtime()
        if runtime is not None:
            try:
                await runtime.delete_document(current_user["uid"], document_id)
            except LookupError:
                raise HTTPException(status_code=404, detail="Document not found") from None
            except StorageUnavailable:
                raise HTTPException(
                    status_code=503, detail="Document indexing is temporarily unavailable.",
                ) from None
            return {"message": f"Document {document_id} deleted successfully"}
        await document_service.delete_document(document_id, user_id=current_user["uid"])
        return {"message": f"Document {document_id} deleted successfully"}
    except HTTPException:
        raise
    except FileNotFoundError:
        raise HTTPException(404, detail="Document not found") from None
    except Exception as e:
        logger.error("Delete failed (%s)", type(e).__name__)
        raise HTTPException(status_code=500, detail="Delete failed. Please try again.")


@router.get("/documents")
async def list_documents(current_user: dict = Depends(get_current_user)):
    """List all uploaded documents"""
    try:
        runtime = _v2_runtime()
        if runtime is not None:
            try:
                sources = await runtime.list_documents(current_user["uid"])
            except StorageUnavailable:
                raise HTTPException(
                    status_code=503, detail="Document indexing is temporarily unavailable.",
                ) from None
            doc_responses = [_v2_response(source) for source in sources]
            return {"documents": doc_responses, "total": len(doc_responses)}
        documents = await document_service.list_documents(user_id=current_user["uid"])
        
        # Convert to DocumentResponse objects
        doc_responses = [
            DocumentResponse(
                id=doc["id"],
                filename=doc.get("original_filename", doc["filename"]),
                status=DocumentStatus(doc.get("status", "ready")),
                chunks=doc.get("chunks", 0),
                highlights=doc.get("highlights", 0),
                size=doc.get("size", 0),
                created_at=doc.get("created_at"),
                error=doc.get("error"),
                coverage=doc.get("coverage"),
            )
            for doc in documents
        ]
        
        return {"documents": doc_responses, "total": len(doc_responses)}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Listing documents failed (%s)", type(e).__name__)
        raise HTTPException(status_code=500, detail="Failed to list documents.")


async def _legacy_preview(owner: str, document_id: str) -> str:
    chunks = await document_service.storage.get_chunks(owner)
    selected = sorted(
        (c for c in chunks if c.user_id == owner and c.document_id == document_id
         and c.content_type == "document"),
        key=lambda c: c.chunk_index,
    )
    overlap = document_service.chunk_overlap
    parts = []
    previous = ""
    for chunk in selected:
        text = chunk.content
        # Legacy chunks strip edge whitespace. Only remove a matching overlap.
        if overlap and previous:
            prefix = text[:overlap].rstrip()
            tail = previous[-overlap:].lstrip()
            if len(text) >= overlap and prefix and previous.endswith(prefix):
                parts.append(text[len(prefix):])
            elif tail and text.startswith(tail):
                parts.append(text[len(tail):])
            else:
                # Whitespace may have been stripped from both edges of the overlap.
                shared = next((n for n in range(min(overlap, len(text), len(previous)), 0, -1)
                               if previous.endswith(text[:n]) and text[n:n+1].isspace()
                               and previous[-n-1:-n].isspace()), 0)
                parts.append(text[shared:] if shared else "\n\n" + text)
        else:
            parts.append(("\n\n" if previous else "") + text)
        previous = text
    return "".join(parts).strip()


@router.get("/documents/{document_id}/preview")
async def get_document_preview(
    document_id: str, response: Response, source_version: str | None = None,
    current_user: dict = Depends(get_current_user),
) -> dict[str, str]:
    """Return indexed text for the signed-in owner's current document version."""
    owner = current_user["uid"]
    try:
        runtime = _v2_runtime()
        if runtime is None:
            version = "original"
            if source_version is not None and source_version != version:
                raise LookupError
            text = await _legacy_preview(owner, document_id)
        else:
            scope = await runtime.storage.resolve_scope(owner, None, [document_id])
            if scope.user_id != owner or len(scope.sources) != 1:
                raise LookupError
            source = scope.sources[0]
            version = source.source_version
            if source.document_id != document_id or (source_version is not None and source_version != version):
                raise LookupError
            parts = []
            slide = None
            for block in await runtime.storage.fetch_source_blocks(scope, document_id):
                if block.owner_id != owner or block.source != source or block.content_type == "highlight":
                    continue
                label = ""
                if block.slide_number and block.slide_number != slide:
                    slide = block.slide_number
                    label = f"Slide {slide}\n"
                parts.append(label + block.raw_text.strip())
            text = "\n\n".join(parts)
        if not text.strip():
            raise LookupError
    except LookupError:
        raise HTTPException(404, detail="No preview available for this document.") from None
    except (RuntimeUnavailable, StorageUnavailable, OSError):
        raise HTTPException(503, detail="Document preview is temporarily unavailable.") from None
    response.headers["Cache-Control"] = "private, no-store"
    return {"text": text, "source_version": version}


@router.get("/documents/{document_id}/content")
async def get_document_content(document_id: str, current_user: dict = Depends(get_current_user),
                               source_version: str | None = None):
    from fastapi.responses import FileResponse
    headers = {"Cache-Control": "private, no-store"}
    try:
        runtime = _v2_runtime()
        if runtime is not None:
            try:
                path, source = await runtime.original_path(current_user["uid"], document_id)
                if source_version is not None and source_version != source.active_version:
                    raise HTTPException(409, "Source version changed. Reload the library.")
            except LookupError:
                raise HTTPException(status_code=404, detail="Document not found") from None
            except StorageUnavailable:
                raise HTTPException(
                    status_code=503, detail="Document indexing is temporarily unavailable.",
                ) from None
            return FileResponse(
                path, filename=source.metadata.filename, media_type=source.metadata.mime_type, headers=headers,
            )
        if source_version is not None:
            raise HTTPException(409, "Source version unavailable.")
        path, filename = await document_service.get_document_file(document_id, current_user["uid"])
        media_type = mimetypes.guess_type(filename)[0] or "application/octet-stream"
        return FileResponse(path, filename=filename, media_type=media_type, headers=headers)
    except HTTPException:
        raise
    except FileNotFoundError:
        raise HTTPException(404, detail="Original file unavailable. Please upload it again.") from None
