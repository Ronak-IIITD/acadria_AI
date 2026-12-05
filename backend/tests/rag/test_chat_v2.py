from datetime import datetime, timezone
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.main import app as production_app
from app.middleware.auth import get_current_user
from app.rag import runtime as runtime_module
from app.rag.contracts import AnswerStatus, Citation, ChunkSpan, Scope, SourceRef
from app.rag.generation import GroundedAnswer, GroundedBlock
from app.rag.orchestration import GroundedResult
from app.routes import chat


async def _noop():
    return None


def _result():
    source = SourceRef(document_id="doc", source_version="v1")
    span = ChunkSpan(source=source, block_id="b1", char_start=0, char_end=5)
    return GroundedResult(
        answer=GroundedAnswer(
            status=AnswerStatus.ANSWERED,
            blocks=(GroundedBlock(type="text", value="Grounded claim.", citation_ids=("E1",)),),
            citations=(Citation(evidence_id="E1", span=span, quote="Alpha",
                                page_index=6, page_label="7"),),
            suggestions=({"text": "Go deeper"},),
            limitations=("semantic support unverified",),
        ),
        scope=Scope(user_id="alice", notebook_id="nb", sources=(source,)),
        filenames={"doc": "notes.pdf"},
    )


def test_v2_chat_payload_keeps_legacy_and_additive_fields():
    response = chat._v2_chat_response(_result())
    payload = response.model_dump()
    assert payload["blocks"][0]["value"] == "Grounded claim."
    assert payload["status"] == "answered"
    assert payload["sources"][0]["title"] == "notes.pdf"
    assert payload["sources"][0]["page"] == "7"
    assert payload["citations"][0]["id"] == "E1"
    assert payload["citations"][0]["quote"] == "Alpha"
    assert payload["suggestions"] == [{"displayText": "Go deeper", "query": "Go deeper"}]
    assert payload["coverage"]["limitations"] == ["semantic support unverified"]


def test_chat_route_uses_grounded_path_only_when_enabled(monkeypatch):
    monkeypatch.setattr(runtime_module.config, "RAG_V2_ENABLED", True)
    monkeypatch.setattr(runtime_module.config, "RAG_V2_CHAT_ENABLED", True)
    calls = []

    async def answer(*args, **kwargs):
        calls.append(kwargs)
        return _result()

    monkeypatch.setattr(
        "app.rag.orchestration.answer_from_sources", answer,
    )
    monkeypatch.setattr(
        runtime_module, "get_runtime",
        lambda: SimpleNamespace(
            storage=object(), embeddings=object(), tokenizer=object(),
            start_background=lambda: None,
            close=lambda: _noop(),
        ),
    )
    app = FastAPI()
    app.include_router(production_app.router)
    async def current_user():
        return {"uid": "alice"}
    app.dependency_overrides[get_current_user] = current_user
    with TestClient(app) as client:
        response = client.post("/api/chat", json={
            "text": "What is a soft margin?", "model": "gemini-flash",
            "document_ids": ["doc"], "level_up_mode": True,
        })
        assert response.status_code == 200, response.text
        payload = response.json()
        assert payload["citations"][0]["id"] == "E1"
        assert calls[0]["document_ids"] == ["doc"] and calls[0]["level_up"] is True

        web = client.post("/api/chat", json={
            "text": "q", "model": "gemini-flash", "use_web_search": True,
        })
        assert web.status_code == 422
        assert web.json()["detail"]["error"] == "external_search_unavailable"


def test_runtime_flag_check_does_not_construct_runtime_when_off(monkeypatch):
    monkeypatch.setattr(runtime_module.config, "RAG_V2_ENABLED", False)
    runtime_module.reset_runtime()
    assert runtime_module.get_runtime() is None
