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


def test_models_endpoint(client):
    response = client.get('/api/models')
    assert response.status_code == 200
    assert response.json()
