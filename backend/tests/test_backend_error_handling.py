"""Validation must be exercised with authentication satisfied, using API field names."""
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.main import app as production_app
from app.middleware.auth import get_current_user
from app.routes import upload
from app.services.document_service import DocumentService
from app.services.rag_storage import LocalJSONStorage


@pytest.fixture
def client(monkeypatch, tmp_path):
    app = FastAPI(middleware=production_app.user_middleware)
    app.include_router(production_app.router)
    app.dependency_overrides[get_current_user] = lambda: {'uid': 'validation-user'}
    monkeypatch.setattr(upload, 'document_service', DocumentService(
        storage=LocalJSONStorage(str(tmp_path / 'rag.json')), upload_dir=tmp_path / 'uploads',
    ))
    with TestClient(app) as client:
        yield client


def test_chat_without_auth(client):
    client.app.dependency_overrides.clear()
    response = client.post('/api/chat', json={'text': 'Hello'})
    assert response.status_code in (401, 403)


@pytest.mark.parametrize('text', ['', '   ', 'x' * 5001])
def test_chat_invalid_message(client, text):
    assert client.post('/api/chat', json={'text': text}).status_code == 422


def test_upload_invalid_file_type(client):
    response = client.post('/api/upload', files={'files': ('test.xyz', b'fake content', 'application/x-xyz')})
    assert response.status_code == 400


def test_upload_too_large(client, monkeypatch):
    monkeypatch.setattr(upload, 'MAX_FILE_SIZE_BYTES', 8)
    response = client.post('/api/upload', files={'files': ('large.txt', b'x' * 9, 'text/plain')})
    assert response.status_code == 413


def test_models_endpoint(client, monkeypatch, free_catalog):
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    response = client.get('/api/models')
    assert response.status_code == 200
    assert response.json()


def test_batch_size_checked_before_indexing(client, monkeypatch):
    monkeypatch.setattr(upload, 'MAX_UPLOAD_BATCH_BYTES', 7)
    response = client.post('/api/upload', files=[
        ('files', ('one.txt', b'abcd', 'text/plain')),
        ('files', ('two.txt', b'efgh', 'text/plain')),
    ])
    assert response.status_code == 413
    assert client.get('/api/documents').json()['documents'] == []


def test_upload_quota_per_account_with_retry(client, monkeypatch):
    from app.middleware import rate_limit
    monkeypatch.setitem(rate_limit.ACCOUNT_LIMITS, "upload", 1)
    files = {'files': ('notes.xyz', b'abcdef', 'text/plain')}
    assert client.post('/api/upload', files=files).status_code == 400
    response = client.post('/api/upload', files=files)
    assert response.status_code == 429
    assert 0 < int(response.headers['retry-after']) <= 60
    client.app.dependency_overrides[get_current_user] = lambda: {'uid': 'other-account'}
    assert client.post('/api/upload', files=files).status_code == 400


def test_progress_expires_and_is_owner_scoped(client, monkeypatch):
    now = upload.time.monotonic()
    monkeypatch.setattr(upload, 'upload_progress', {
        "old": (now - upload.PROGRESS_TTL_SECONDS - 1, {"user_id": "validation-user", "status": "finished"}),
        "recent": (now, {"user_id": "other", "status": "finished"}),
    })
    for batch in ("old", "recent"):
        assert client.get('/api/upload/progress/' + batch).json() == {"status": "not_found"}
    assert set(upload.upload_progress) == {"recent"}


def test_budgeted_study_tools_include_last_section(monkeypatch):
    import asyncio
    from types import SimpleNamespace
    from app.routes import study_tools

    async def chunks(owner):
        assert owner == "learner"
        return [SimpleNamespace(document_id="id", content_type="document", chunk_index=i,
                                content=word * 16) for i, word in enumerate(["A", "B", "C"])]

    prompts = []

    async def condense(prompt):
        prompts.append(prompt)
        return prompt[-1]

    monkeypatch.setattr(study_tools, 'MAX_CONTEXT_CHARS', 32)
    monkeypatch.setattr(study_tools.rag_service.storage, 'get_chunks', chunks)
    monkeypatch.setattr(study_tools, 'generate_text_response', condense)
    assert asyncio.run(study_tools.get_document_text("id", "learner")) == "A\n\nB\n\nC"
    assert len(prompts) == 3


def test_embedding_batches_bound_provider_failures(monkeypatch, caplog):
    from app.services import embedding_service
    service = embedding_service.EmbeddingService()
    service.api_available = True
    calls = []

    def embed(*, content, request_options, **kwargs):
        calls.append(len(content))
        assert request_options['timeout'] <= 10
        if len(calls) > 1:
            raise RuntimeError('PRIVATE_DETAILS')
        return {"embedding": [[1.0] * 768 for _ in content]}

    monkeypatch.setattr(embedding_service.genai, "embed_content", embed, raising=False)
    vectors = service.batch_generate_embeddings(["synthetic"] * 35)
    assert calls == [16, 16]
    assert len(vectors[0]) == 768 and vectors[16:] == [None] * 19
    assert "PRIVATE_DETAILS" not in caplog.text
