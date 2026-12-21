"""Exercise ingestion with disposable data and no external providers."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.middleware.auth import get_current_user
from app.rag.contracts import Scope, SourceBlock, SourceRef
from app.rag.errors import StorageUnavailable
from app.routes import upload
from app.services.document_service import DocumentService
from app.services.rag_storage import DocumentChunk, LocalJSONStorage


def test_mixed_upload_keeps_order_and_only_indexes_readable_authorized_sources(tmp_path, monkeypatch):
    service = DocumentService(
        storage=LocalJSONStorage(str(tmp_path / "rag.json")), upload_dir=tmp_path / "originals",
        embedding_service=SimpleNamespace(batch_generate_embeddings=lambda texts: [None] * len(texts)),
    )
    monkeypatch.setattr(upload, "document_service", service)
    monkeypatch.setattr(upload, "_v2_runtime", lambda: None)
    app = FastAPI()
    app.include_router(upload.router, prefix="/api")
    files = [
        ("files", ("bad.pdf", b"wrong signature", "application/pdf")),
        ("files", ("data.txt", "Row 2\nTerm: λ\nValue: 500 nm".encode(), "text/plain")),
        ("files", ("data.txt", b"private\x00bytes", "text/plain")),
        ("files", ("empty.txt", b"   ", "text/plain")),
    ]
    with TestClient(app) as client:
        assert client.post("/api/upload", files=files).status_code in (401, 403)
        app.dependency_overrides[get_current_user] = lambda: {"uid": "ingestion-user"}
        result = client.post("/api/upload", files=files)
        assert result.status_code == 200
        batch = result.json()
        assert (batch["successful"], batch["failed"]) == (1, 3)
        invalid, valid, binary, empty = batch["documents"]
        assert "signature" in invalid["error"]
        assert "UTF-8" in binary["error"] and "private" not in binary["error"]
        assert "readable text" in empty["error"]
        path = f"/api/documents/{valid['document_id']}/content"
        assert client.get(path).content == files[1][1][1]
        assert client.get("/api/documents").json()["total"] == 1
        app.dependency_overrides[get_current_user] = lambda: {"uid": "other-ingestion-user"}
        assert client.get(path).status_code == 404


def test_temporary_storage_failure_preserves_other_results(monkeypatch):
    ready = SimpleNamespace(state="ready", document_id="first", chunk_count=1,
                            active_version="v1", coverage=None)
    partial = SimpleNamespace(state="partial", document_id="third", chunk_count=1,
                              active_version="v2", coverage=None)
    runtime = SimpleNamespace(
        list_documents=AsyncMock(return_value=[]),
        ingest_document=AsyncMock(side_effect=[
            ready, StorageUnavailable("private details"), partial, StorageUnavailable(),
        ]),
    )
    monkeypatch.setattr(upload, "_v2_runtime", lambda: runtime)
    app = FastAPI()
    app.include_router(upload.router, prefix="/api")
    app.dependency_overrides[get_current_user] = lambda: {"uid": "batch-user"}
    files = [("files", ("same.txt", content, "text/plain")) for content in (b"a", b"b", b"c")]
    with TestClient(app) as client:
        response = client.post("/api/upload", files=files)
        assert response.status_code == 200
        batch = response.json()
        assert (batch["successful"], batch["failed"]) == (2, 1)
        assert [item["document_id"] for item in batch["documents"]] == ["first", None, "third"]
        assert batch["documents"][2]["document_status"] == "partial"
        assert "temporarily unavailable" in batch["documents"][1]["error"]
        assert "private details" not in response.text
        assert client.post("/api/upload", files=files[:1]).status_code == 503


def test_document_preview_reads_only_ordered_owner_text_and_removes_overlap(monkeypatch):
    owner = "preview-user"
    step = 16
    text = "A" * step + " BC " + "D" * (step - 4) + "λ = 500 nm."
    service = DocumentService(storage=SimpleNamespace(get_chunks=AsyncMock()))
    service.chunk_size, service.chunk_overlap = 20, 4
    parts = service._chunk_text(text)
    assert len(parts) > 1
    chunks = [
        DocumentChunk(part, None, "notes", "notes.docx", i, len(parts), "document", owner)
        for i, part in enumerate(parts)
    ]
    service.storage.get_chunks.return_value = [
        *reversed(chunks),
        DocumentChunk("highlight", None, "notes", "notes.docx", 0, 1, "highlight", owner),
        DocumentChunk("other", None, "other", "notes.docx", 0, 1, "document", owner),
    ]
    monkeypatch.setattr(upload, "document_service", service)
    monkeypatch.setattr(upload, "_v2_runtime", lambda: None)
    app = FastAPI()
    app.include_router(upload.router, prefix="/api")
    path = "/api/documents/notes/preview"
    with TestClient(app) as client:
        assert client.get(path).status_code in (401, 403)
        service.storage.get_chunks.assert_not_awaited()
        app.dependency_overrides[get_current_user] = lambda: {"uid": owner}
        response = client.get(path + "?source_version=original")
        assert response.status_code == 200
        assert response.json() == {"text": text, "source_version": "original"}
        assert "no-store" in response.headers["cache-control"]
        service.storage.get_chunks.assert_awaited_once_with(owner)
        assert client.get(path + "?source_version=v2").status_code == 404
        app.dependency_overrides[get_current_user] = lambda: {"uid": "other-user"}
        assert client.get(path).status_code == 404
        service.storage.get_chunks.assert_awaited_with("other-user")


def test_original_rejects_stale_reader_versions(monkeypatch, tmp_path):
    path = tmp_path / "test.pdf"
    path.write_bytes(b"new")
    source = SimpleNamespace(active_version="new", metadata=SimpleNamespace(filename=path.name, mime_type="application/pdf"))
    runtime = SimpleNamespace(original_path=AsyncMock(return_value=(path, source)))
    monkeypatch.setattr(upload, "_v2_runtime", lambda: runtime)
    app = FastAPI()
    app.include_router(upload.router, prefix="/api")
    app.dependency_overrides[get_current_user] = lambda: {"uid": "student"}
    with TestClient(app) as client:
        url = "/api/documents/one/content?source_version="
        assert client.get(url + "old").status_code == 409
        response = client.get(url + "new")
        assert response.content == b"new"
        assert "no-store" in response.headers["cache-control"]


def test_preview_uses_active_scoped_blocks_without_legacy_fallback(monkeypatch):
    ref = SourceRef(document_id="deck", source_version="v2")
    scope = Scope(user_id="student", notebook_id="notebook", sources=(ref,))
    block = SourceBlock(source=ref, owner_id="student", block_id="b1", slide_number=1, raw_text="Waves")
    storage = SimpleNamespace(
        resolve_scope=AsyncMock(return_value=scope),
        fetch_source_blocks=AsyncMock(return_value=[
            block,
            block.model_copy(update={"block_id": "b2", "order": 1, "raw_text": "Visible light"}),
            block.model_copy(update={"slide_number": 3, "block_id": "b3", "order": 2, "raw_text": "Spectrum"}),
            block.model_copy(update={"source": SourceRef(document_id="deck", source_version="v1")}),
            block.model_copy(update={"owner_id": "outsider"}),
            block.model_copy(update={"content_type": "highlight"}),
        ]),
    )
    monkeypatch.setattr(upload, "_v2_runtime", lambda: SimpleNamespace(storage=storage))
    monkeypatch.setattr(upload, "document_service", None)
    app = FastAPI()
    app.include_router(upload.router, prefix="/api")
    app.dependency_overrides[get_current_user] = lambda: {"uid": "student"}
    path = "/api/documents/deck/preview"
    with TestClient(app) as client:
        assert client.get(path + "?source_version=v1").status_code == 404
        storage.resolve_scope.assert_awaited_once_with("student", None, ["deck"])
        storage.fetch_source_blocks.assert_not_awaited()
        assert client.get(path).json() == {
            "text": "Slide 1\nWaves\n\nVisible light\n\nSlide 3\nSpectrum", "source_version": "v2",
        }
        storage.fetch_source_blocks.assert_awaited_once_with(scope, "deck")
        storage.fetch_source_blocks.return_value = []
        assert client.get(path).status_code == 404
        storage.resolve_scope.side_effect = LookupError("deleted or unauthorized")
        assert client.get(path).status_code == 404
        storage.resolve_scope.side_effect = StorageUnavailable("private details")
        response = client.get(path)
        assert response.status_code == 503 and "private details" not in response.text
