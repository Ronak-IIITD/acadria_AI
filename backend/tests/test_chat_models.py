"""Dynamic free-model discovery, chat route, quota, and SSE contract tests."""
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import config
from app.middleware.auth import get_current_user
from app.models.schemas import ChatResponse, ContentBlock
from app.routes import chat, models
from app.services import openrouter_service
from app.services.openrouter_service import (
    CURATED_MODEL_IDS,
    DEFAULT_MODEL,
    OpenRouterError,
)
from app.services.rag_service_improved import PreparedAnswer


@pytest.fixture
def identity():
    return {"uid": "test-user"}


@pytest.fixture
def client(monkeypatch, identity, free_catalog):
    for provider in ("OPENROUTER",):
        monkeypatch.delenv(f"{provider}_API_KEY", raising=False)
    app = FastAPI()
    app.include_router(models.router, prefix="/api")
    app.include_router(chat.router, prefix="/api")
    app.dependency_overrides[get_current_user] = lambda: identity
    with TestClient(app) as test_client:
        yield test_client


def answer(text="answer"):
    return ChatResponse(blocks=[ContentBlock(type="text", value=text)])


def sse_events(body):
    events = []
    event = None
    for line in body.splitlines():
        if line.startswith("event: "):
            event = line.removeprefix("event: ")
        elif line.startswith("data: "):
            events.append((event, line.removeprefix("data: ")))
    return events


def test_missing_configuration_fails_closed_with_clear_error(client):
    chat_response = client.post("/api/chat", json={"text": "gravity"})
    assert chat_response.status_code == 503
    assert chat_response.json()["detail"]["error"] == "provider_configuration"
    models_response = client.get("/api/models")
    assert models_response.status_code == 503
    assert models_response.json()["detail"]["error"] == "provider_configuration"


def test_models_lists_only_live_verified_curated_free_models(client, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic-private")
    result = client.get("/api/models")
    assert result.status_code == 200
    assert "synthetic-private" not in result.text
    catalog = result.json()
    assert [row["id"] for row in catalog] == list(CURATED_MODEL_IDS)
    assert catalog[0]["name"] == "Auto · Free Models Router"
    for row in catalog:
        assert row["is_local"] is False
        assert row["curated"] is True
        assert row["context_length"] == 100000
        assert row["input_modalities"] == ["text"]
        assert "OpenRouter" in row["description"]
        assert client.get("/api/models/" + row["id"]).json() == row
    assert client.get("/api/models/gpt4all").status_code == 404
    assert client.get("/api/models/perplexity/pplx-decider-v1.3:free").status_code == 404


def test_curated_listing_rechecks_live_eligibility(client, monkeypatch, free_catalog):
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    entry = next(item for item in free_catalog if item["id"] == "google/gemma-4-31b-it:free")
    entry["pricing"]["prompt"] = "0.000001"
    openrouter_service.reset_openrouter_cache()
    catalog = client.get("/api/models").json()
    assert "google/gemma-4-31b-it:free" not in [row["id"] for row in catalog]


def test_models_endpoint_fails_closed_when_catalog_unavailable(client, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")

    async def fail(settings):
        raise OpenRouterError(
            503, "model_catalog_unavailable",
            "Could not verify free model availability.",
            "Please try again in a moment.",
        )

    monkeypatch.setattr(openrouter_service.get_registry(), "_fetch_catalog", fail)
    response = client.get("/api/models")
    assert response.status_code == 503
    assert response.json()["detail"]["error"] == "model_catalog_unavailable"


def test_omitted_model_uses_auto_and_verified_dynamic_ids_are_allowed(client, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    generate = AsyncMock(return_value=answer())
    monkeypatch.setattr(chat.rag_service, "generate_response", generate)
    response = client.post("/api/chat", json={"text": "gravity", "document_ids": ["A"]})
    assert response.status_code == 200
    assert generate.await_args.kwargs["model_name"] == DEFAULT_MODEL
    generate.reset_mock()

    response = client.post("/api/chat", json={
        "model": "z-ai/glm-5.3:free", "text": "gravity", "document_ids": ["A"],
    })
    assert response.status_code == 200
    assert generate.await_args.kwargs["model_name"] == "z-ai/glm-5.3:free"


@pytest.mark.parametrize("model", [
    "gemini", "gemini-flash", "gemini-pro", "grok", "groq", "llama2", "gpt4all",
    "gemma-unknown", "unknown", "", None, "ollama/qwen3.5:4b", "paid/model",
    "vendor/model:free", "paid/model:free", "missing-price/model:free",
    "nonchat-endpoint/model:free",
])
@pytest.mark.parametrize("v2", [False, True])
def test_unsupported_models_never_fall_back(client, monkeypatch, model, v2):
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    monkeypatch.setattr(config, "RAG_V2_ENABLED", v2)
    monkeypatch.setattr(config, "RAG_V2_CHAT_ENABLED", v2)
    generate = AsyncMock()
    monkeypatch.setattr(chat.rag_service, "generate_response", generate)
    response = client.post("/api/chat", json={"model": model, "text": "gravity"})
    assert response.status_code == 422
    assert response.json()["detail"]["error"] == "unsupported_model"
    assert "verified free chat model" in response.json()["detail"]["suggestion"]
    generate.assert_not_called()


@pytest.mark.parametrize("model, code", [
    ("perplexity/pplx-decider-v1.3:free", "model_not_for_chat"),
    ("perplexity/pplx-decider-flash-v1.3:free", "model_not_for_chat"),
    ("decisions/model:free", "model_not_for_chat"),
    ("image/model:free", "model_not_for_chat"),
])
def test_decisions_models_are_rejected_as_non_chat(client, monkeypatch, model, code):
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    generate = AsyncMock()
    monkeypatch.setattr(chat.rag_service, "generate_response", generate)
    response = client.post("/api/chat", json={"model": model, "text": "gravity"})
    assert response.status_code == 422
    assert response.json()["detail"]["error"] == code
    assert "Decisions API" in response.json()["detail"]["suggestion"]
    generate.assert_not_called()


def test_web_search_is_rejected_before_generation(client, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    generate = AsyncMock()
    monkeypatch.setattr(chat.rag_service, "generate_response", generate)
    response = client.post("/api/chat", json={
        "text": "gravity", "use_web_search": True,
    })
    assert response.status_code == 422
    assert response.json()["detail"]["error"] == "external_search_unavailable"
    generate.assert_not_called()


@pytest.mark.parametrize("error,status,code", [
    ("quota PRIVATE_TOKEN", 503, "model_overload"),
    ("invalid request PRIVATE_TOKEN", 500, "internal_error"),
])
def test_provider_failures_are_sanitized(
    client, monkeypatch, error, status, code, capsys,
):
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    generate = AsyncMock(side_effect=RuntimeError(error))
    monkeypatch.setattr(chat.rag_service, "generate_response", generate)
    response = client.post("/api/chat", json={"text": "gravity"})
    assert response.status_code == status
    assert response.json()["detail"]["error"] == code
    assert "PRIVATE_TOKEN" not in response.text + capsys.readouterr().out


def test_user_daily_quota_is_per_account_and_returns_retry_after(
    client, monkeypatch, identity,
):
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    monkeypatch.setenv("AI_USER_DAILY_MESSAGE_LIMIT", "2")
    generate = AsyncMock(return_value=answer())
    monkeypatch.setattr(chat.rag_service, "generate_response", generate)
    request = {"text": "gravity", "document_ids": ["A"]}
    assert client.post("/api/chat", json=request).status_code == 200
    assert client.post("/api/chat", json=request).status_code == 200
    blocked = client.post("/api/chat", json=request)
    assert blocked.status_code == 429
    assert blocked.json()["detail"]["error"] == "user_daily_limit_exceeded"
    assert int(blocked.headers["retry-after"]) > 0
    assert generate.await_count == 2

    identity["uid"] = "other-user"
    assert client.post("/api/chat", json=request).status_code == 200


def make_stream_rag(monkeypatch, prepared, chunks=None, error=None):
    async def prepare_response(**kwargs):
        return prepared

    async def stream_prepared(_prepared):
        for chunk in (chunks or []):
            yield chunk
        if error is not None:
            raise error

    monkeypatch.setattr(chat.rag_service, "prepare_response", prepare_response)
    monkeypatch.setattr(chat.rag_service, "stream_prepared", stream_prepared)


def test_stream_endpoint_emits_meta_deltas_and_final_response(client, monkeypatch):
    import json
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    prepared = PreparedAnswer(
        prompt="Grounded prompt", sources=[{"title": "doc.pdf"}], model_name=DEFAULT_MODEL,
    )
    make_stream_rag(monkeypatch, prepared, chunks=["Hel", "lo"])
    with client.stream("POST", "/api/chat/stream", json={
        "text": "gravity", "document_ids": ["A"],
    }) as response:
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        assert response.headers["cache-control"] == "no-cache"
        body = "".join(response.iter_text())
    events = sse_events(body)
    assert [name for name, _ in events] == ["meta", "delta", "delta", "done"]
    assert json.loads(events[0][1]) == {
        "sources": [{"title": "doc.pdf"}], "status": "streaming",
    }
    assert json.loads(events[1][1]) == {"text": "Hel"}
    assert json.loads(events[2][1]) == {"text": "lo"}
    final = json.loads(events[3][1])
    assert final["blocks"] == [{
        "type": "text", "value": "Hello", "language": None, "filename": None,
    }]
    assert final["sources"] == [{"title": "doc.pdf"}]


def test_stream_endpoint_before_first_chunk_returns_http_error(client, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    prepared = PreparedAnswer(prompt="p", sources=[], model_name=DEFAULT_MODEL)
    make_stream_rag(monkeypatch, prepared, error=OpenRouterError(
        503, "model_overload", "Busy", "Try later", retryable=True,
    ))
    response = client.post("/api/chat/stream", json={"text": "gravity", "document_ids": ["A"]})
    assert response.status_code == 503
    assert response.json()["detail"]["error"] == "model_overload"


def test_stream_endpoint_after_first_chunk_emits_error_without_done(client, monkeypatch):
    import json
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    prepared = PreparedAnswer(prompt="p", sources=[{"title": "doc.pdf"}], model_name=DEFAULT_MODEL)
    make_stream_rag(monkeypatch, prepared, chunks=["Partial"], error=OpenRouterError(
        503, "model_overload", "Busy", "Try later", retryable=True,
    ))
    response = client.post("/api/chat/stream", json={"text": "gravity", "document_ids": ["A"]})
    assert response.status_code == 200
    events = sse_events(response.text)
    assert [name for name, _ in events] == ["meta", "delta", "error"]
    assert json.loads(events[1][1]) == {"text": "Partial"}
    assert json.loads(events[2][1])["error"] == "model_overload"


def test_stream_endpoint_v2_emits_done_only(client, monkeypatch):
    import json
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic")
    monkeypatch.setattr(config, "RAG_V2_ENABLED", True)
    monkeypatch.setattr(config, "RAG_V2_CHAT_ENABLED", True)
    called = {}

    async def v2_result(message, model, user):
        called["model"] = model
        return object()

    monkeypatch.setattr(chat, "_v2_result", v2_result)
    monkeypatch.setattr(chat, "_v2_chat_response", lambda result: answer("V2 answer"))
    response = client.post("/api/chat/stream", json={
        "text": "gravity", "document_ids": ["A"],
    })
    assert response.status_code == 200
    events = sse_events(response.text)
    assert [name for name, _ in events] == ["done"]
    assert json.loads(events[0][1])["blocks"] == [{
        "type": "text", "value": "V2 answer", "language": None, "filename": None,
    }]
    assert called["model"] == DEFAULT_MODEL
