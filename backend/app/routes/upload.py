import uuid
import logging
from typing import List, Optional
from fastapi import APIRouter, UploadFile, File, HTTPException, Depends
from app.services.document_service import DocumentService
from app.middleware.auth import get_current_user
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

# Track upload progress per user (in-memory, reset on server restart)
# In production, use Redis or durable storage
upload_progress: dict = {}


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
        logger.warning(
            f"MIME type mismatch: filename extension .{file_extension} "
            f"but content_type={file.content_type}"
        )
        # Note: We allow the extension-based check to pass but log the mismatch

    # Validate file signature to prevent spoofing
    try:
        validate_file_signature(file)
    except HTTPException:
        raise
    except Exception as e:
        logger.warning(f"File signature validation error: {e}")
        # Don't block upload on signature error, just warn


async def enforce_file_size_streaming(
    file: UploadFile, max_bytes: int
) -> tuple[Optional[UploadFile], bool]:
    """
    Enforce maximum file size while streaming.
    Returns the file and a flag indicating if it exceeded the limit.
    """
    file_size = 0
    chunk_size = 1024 * 1024  # 1MB chunks

    # We need to read the file to check size, but also pass it to processing
    # Read in chunks and track size
    chunks = []
    while True:
        chunk = await file.read(chunk_size)
        if not chunk:
            break
        file_size += len(chunk)
        if file_size > max_bytes:
            # File too large - close and reject
            await file.close()
            return None, False
        chunks.append(chunk)

    # Reset file cursor - combine chunks into a new file-like object
    combined = b"".join(chunks)
    file.file = __import__("io").BytesIO(combined)
    return file, True


@router.post("/upload")
async def upload_documents(
    files: List[UploadFile] = File(...), current_user: dict = Depends(get_current_user)
):
    user_id = current_user["uid"]
    if len(files) > MAX_FILES_PER_REQUEST:
        raise HTTPException(status_code=400, detail=f"Maximum {MAX_FILES_PER_REQUEST} files per request")
    try:
        runtime = _v2_runtime()
    except RuntimeUnavailable:
        raise HTTPException(status_code=503, detail="Document indexing is not configured.") from None
    existing_docs = (
        await runtime.list_documents(user_id) if runtime is not None
        else await document_service.list_documents(user_id)
    )
    if len(existing_docs) + len(files) > MAX_DOCUMENTS_PER_USER:
        raise HTTPException(status_code=400, detail=f"Maximum {MAX_DOCUMENTS_PER_USER} documents per user")
    for file in files:
        validate_file(file)

    results = []
    batch_id = str(uuid.uuid4())
    progress = {"user_id": user_id, "total": len(files), "current": 0, "status": "processing"}
    upload_progress[batch_id] = progress
    for index, original in enumerate(files):
        filename = original.filename
        progress.update(current=index + 1, filename=filename, status="processing")
        try:
            file, size_ok = await enforce_file_size_streaming(original, MAX_FILE_SIZE_BYTES)
            if not size_ok:
                if len(files) == 1:
                    raise HTTPException(status_code=413, detail=f"Maximum file size is {MAX_FILE_SIZE_MB}MB")
                raise ValueError(f"File exceeds maximum size of {MAX_FILE_SIZE_MB}MB")
            if runtime is not None:
                try:
                    source = await runtime.ingest_document(
                        user_id, filename, file.content_type, await file.read(),
                    )
                except StorageUnavailable:
                    raise HTTPException(
                        status_code=503, detail="Document indexing is temporarily unavailable.",
                    ) from None
                failed = source.state == "failed"
                results.append({
                    "filename": filename, "document_id": source.document_id,
                    "status": "error" if failed else "success",
                    "chunks": source.chunk_count, "document_status": source.state,
                    "state": source.state,
                    "coverage": source.coverage.model_dump() if source.coverage else None,
                    **({"error": "Indexing failed. The original was retained for retry."} if failed else {}),
                })
                continue
            document_id = await document_service.process_document(file=file, user_id=user_id)
            results.append({
                "filename": filename, "document_id": document_id, "status": "success",
                "chunks": await document_service.get_document_chunk_count(document_id, user_id),
                "document_status": "ready",
            })
        except HTTPException:
            progress["status"] = "error"
            raise
        except Exception as error:
            logger.exception("Upload processing failed for %s", filename)
            results.append({
                "filename": filename, "document_id": None, "status": "error",
                "error": str(error) if isinstance(error, ValueError) else "File processing failed. Please check the file and try again.",
            })
        finally:
            await original.close()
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
    if batch_id in upload_progress:
        progress = upload_progress[batch_id]
        # Check ownership - user_id is now stored in progress payload
        if progress.get("user_id") == current_user["uid"]:
            return progress
    return {"status": "not_found"}


@router.delete("/documents/{document_id}")
async def delete_document(
    document_id: str, current_user: dict = Depends(get_current_user)
):
    """Delete a specific document from the vector store"""
    try:
        logger.info(
            f"User {current_user['uid']} deleting document {document_id}"
        )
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
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Delete error: {e}")
        raise HTTPException(status_code=500, detail="Delete failed. Please try again.")


@router.get("/documents")
async def list_documents(current_user: dict = Depends(get_current_user)):
    """List all uploaded documents"""
    try:
        logger.info(f"User {current_user['uid']} listing documents")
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
            )
            for doc in documents
        ]
        
        return {"documents": doc_responses, "total": len(doc_responses)}
    except Exception as e:
        logger.error(f"List documents error: {e}")
        raise HTTPException(status_code=500, detail="Failed to list documents.")


@router.get("/documents/{document_id}/content")
async def get_document_content(document_id: str, current_user: dict = Depends(get_current_user)):
    from fastapi.responses import FileResponse
    try:
        runtime = _v2_runtime()
        if runtime is not None:
            try:
                path, source = await runtime.original_path(current_user["uid"], document_id)
            except LookupError:
                raise HTTPException(status_code=404, detail="Document not found") from None
            except StorageUnavailable:
                raise HTTPException(
                    status_code=503, detail="Document indexing is temporarily unavailable.",
                ) from None
            return FileResponse(
                path, filename=source.metadata.filename, media_type=source.metadata.mime_type,
            )
        path, filename = await document_service.get_document_file(document_id, current_user["uid"])
        return FileResponse(path, filename=filename)
    except HTTPException:
        raise
    except FileNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error))
