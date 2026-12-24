"""Discovery and dispatch must agree even if a client submits an old model ID."""
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import config
from app.middleware.auth import get_current_user
from app.routes import chat, models
from app.services.openrouter_service import OPENROUTER_MODELS


@pytest.fixture
def client(monkeypatch):
    monkeypatch.delenv("OLLAMA_CHAT_ENABLED", raising=False)
    for provider in ("GEMINI", "OPENROUTER", "GROQ", "GROK"):
        monkeypatch.delenv(provider + "_API_KEY", raising=False)
    app = FastAPI()
    app.include_router(models.router, prefix="/api")
    app.include_router(chat.router, prefix="/api")
    app.dependency_overrides[get_current_user] = lambda: {"uid": "test-user"}
    with TestClient(app) as client:
        yield client


def test_local_chat_is_opt_in_and_works_without_cloud_keys(client, monkeypatch):
    model = "ollama/qwen3.5:4b"
    request = {"model": model, "text": "Explain shade", "document_ids": []}
    assert client.post("/api/chat", json=request).status_code == 503
    monkeypatch.setenv("OLLAMA_CHAT_ENABLED", "true")
    first, = client.get("/api/models").json()
    assert first["id"] == model and first["is_local"] is True
    assert "Qwen 3.5 4B" in first["name"]
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    assert client.get("/api/models").json()[0] == first
    assert client.post("/api/chat", json={**request, "model": "ollama/glm-5:cloud"}).status_code == 422


def test_incomplete_local_response_fails_closed(monkeypatch):
    import asyncio
    import httpx
    from app.rag.orchestration import build_completion
    from app.services.openrouter_service import OpenRouterError

    monkeypatch.setenv("OLLAMA_CHAT_ENABLED", "true")
    async def truncated(self, url, **kwargs):
        assert url == "http://127.0.0.1:11434/api/chat"
        return httpx.Response(200, json={"done": True, "done_reason": "length",
                                         "message": {"content": "private excerpt"}})
    monkeypatch.setattr(httpx.AsyncClient, "post", truncated)
    complete = build_completion("ollama/qwen3.5:4b")
    with pytest.raises(OpenRouterError) as caught:
        asyncio.run(complete("synthetic question"))
    assert caught.value.status_code == 503
    assert "private excerpt" not in str(caught.value.detail)


def test_discovery_includes_only_configured_choices(client, monkeypatch):
    assert client.get("/api/models").json() == []
    assert client.get("/api/models/gpt4all").status_code == 404
    monkeypatch.setenv("GEMINI_API_KEY", "synthetic-private")
    monkeypatch.setattr(config, "GEMINI_MODEL", "test-google")
    monkeypatch.setattr(config, "GEMINI_PRO_MODEL", "test-google")
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic-private")
    monkeypatch.setenv("GROQ_API_KEY", "synthetic-private")
    monkeypatch.setenv("GROQ_MODEL", "test-groq")
    monkeypatch.setenv("GROK_API_KEY", "YOUR_GROK_API_KEY_HERE")
    result = client.get("/api/models")
    assert "synthetic-private" not in result.text
    catalog = result.json()
    assert [row["id"] for row in catalog] == list(OPENROUTER_MODELS)
    assert all("OpenRouter" in row["name"] for row in catalog)
    for row in catalog:
        assert row["is_local"] is False
        assert client.get("/api/models/" + row["id"]).json() == row


@pytest.mark.parametrize("v2", [False, True])
@pytest.mark.parametrize("model", ["gemini", "gemini-flash", "gemini-pro", "grok", "groq",
                                   "llama2", "gpt4all", "gemma-unknown", "unknown", "", None])
def test_unsupported_models_never_fall_back_to_google(client, monkeypatch, v2, model):
    monkeypatch.setenv("GEMINI_API_KEY", "synthetic")
    monkeypatch.setattr(config, "RAG_V2_ENABLED", v2)
    monkeypatch.setattr(config, "RAG_V2_CHAT_ENABLED", v2)
    generate = AsyncMock()
    monkeypatch.setattr(chat.rag_service, "generate_response", generate)
    response = client.post("/api/chat", json={"model": model, "text": "gravity"})
    assert response.status_code == 422
    assert response.json()["detail"]["error"] == "unsupported_model"
    generate.assert_not_called()


def test_missing_credentials_and_web_search_are_rejected(client):
    assert client.post("/api/chat", json={"text": "gravity"}).status_code == 503
    response = client.post("/api/chat", json={"text": "gravity", "use_web_search": True})
    assert response.status_code == 422
    assert response.json()["detail"]["error"] == "external_search_unavailable"


@pytest.mark.parametrize("error,status", [("quota", 503), ("invalid request", 500)])
def test_provider_failures_are_sanitized(client, monkeypatch, error, status, capsys):
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    generate = AsyncMock(side_effect=RuntimeError(f"{error} PRIVATE_TOKEN"))
    monkeypatch.setattr(chat.rag_service, "generate_response", generate)
    response = client.post("/api/chat", json={"text": "gravity"})
    assert response.status_code == status
    assert "PRIVATE_TOKEN" not in response.text + capsys.readouterr().out


def test_omitted_model_uses_openrouter(client, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    generate = AsyncMock(return_value={"blocks": [{"type": "text", "value": "answer"}]})
    monkeypatch.setattr(chat.rag_service, "generate_response", generate)
    response = client.post("/api/chat", json={"text": "gravity", "document_ids": ["A"]})
    assert response.status_code == 200
    assert generate.await_args.kwargs["model_name"] == OPENROUTER_MODELS[0]
