from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.main import app as production_app
from app.middleware.auth import get_current_user
from app.models.schemas import ChatMessage
from app.rag import runtime as runtime_module
from app.rag.contracts import AnswerStatus, Citation, ChunkSpan, Scope, SourceRef
from app.rag.generation import GroundedAnswer, GroundedBlock
from app.rag.orchestration import GroundedResult
from app.routes import chat
from app.services.openrouter_service import OPENROUTER_MODELS


@pytest.fixture(autouse=True)
def configured_providers(monkeypatch, free_catalog):
    for provider in ("GEMINI", "OPENROUTER", "GROQ", "GROK"):
        monkeypatch.setenv(provider + "_API_KEY", "synthetic")
    monkeypatch.setenv("GROQ_MODEL", "test-llama")
    monkeypatch.setenv("GROK_MODEL", "test-grok")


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
    assert payload["blocks"][0]["citation_ids"] == ["E1"]
    assert payload["status"] == "answered"
    assert payload["sources"][0]["title"] == "notes.pdf"
    assert payload["sources"][0]["page"] == "7"
    assert payload["sources"][0]["source_version"] == "v1"
    assert payload["citations"][0]["id"] == "E1"
    assert payload["citations"][0]["quote"] == "Alpha"
    assert payload["suggestions"] == [{"displayText": "Go deeper", "query": "Go deeper"}]
    assert payload["coverage"]["limitations"] == ["semantic support unverified"]


@pytest.mark.parametrize("selection", [{}, {"document_ids": None}, {"document_ids": []}])
def test_v2_chat_requires_explicit_sources_before_retrieval(monkeypatch, selection):
    monkeypatch.setattr(chat.config, "RAG_V2_ENABLED", True)
    monkeypatch.setattr(chat.config, "RAG_V2_CHAT_ENABLED", True)
    monkeypatch.setattr(runtime_module, "get_runtime", lambda: SimpleNamespace(
        storage=object(), embeddings=object(), tokenizer=object(),
    ))
    app = FastAPI()
    app.include_router(chat.router, prefix="/api")
    app.dependency_overrides[get_current_user] = lambda: {"uid": "alice"}
    with TestClient(app) as client:
        response = client.post("/api/chat", json={"text": "Explain margins.", **selection})
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "insufficient_evidence"
    assert payload["limitations"] == ["no_selected_sources"]
    assert payload["sources"] == payload["citations"] == []
    assert "Select a document" in payload["blocks"][0]["value"]


def test_v2_chat_rejects_mixed_unavailable_selection_without_fallback(monkeypatch):
    monkeypatch.setattr(chat.config, "RAG_V2_ENABLED", True)
    monkeypatch.setattr(chat.config, "RAG_V2_CHAT_ENABLED", True)

    async def resolve_scope(owner_id, notebook_id, document_ids):
        assert (owner_id, notebook_id, document_ids) == ("alice", None, ["doc", "foreign"])
        raise LookupError("Private document owned by Bob")

    monkeypatch.setattr(runtime_module, "get_runtime", lambda: SimpleNamespace(
        storage=SimpleNamespace(resolve_scope=resolve_scope), embeddings=object(), tokenizer=object(),
    ))
    app = FastAPI()
    app.include_router(chat.router, prefix="/api")
    app.dependency_overrides[get_current_user] = lambda: {"uid": "alice"}
    with TestClient(app) as client:
        response = client.post("/api/chat", json={
            "text": "Explain margins.", "document_ids": ["doc", "foreign"],
        })
    assert response.status_code == 422
    assert response.json()["detail"]["error"] == "source_unavailable"
    assert "Bob" not in response.text


@pytest.mark.parametrize("model", OPENROUTER_MODELS)
def test_chat_route_uses_grounded_path_only_when_enabled(monkeypatch, model):
    monkeypatch.setattr(runtime_module.config, "RAG_V2_ENABLED", True)
    monkeypatch.setattr(runtime_module.config, "RAG_V2_STUDY_ENABLED", True)
    monkeypatch.setattr(runtime_module.config, "RAG_V2_DATABASE_URL", "postgresql://mock.invalid/test")
    monkeypatch.setattr(runtime_module.config, "RAG_V2_CHAT_ENABLED", True)
    monkeypatch.setattr(runtime_module.config, "RAG_V2_PLANNING_ENABLED", True, raising=False)
    monkeypatch.setattr(runtime_module.config, "RAG_V2_COMPARISON_ENABLED", True, raising=False)
    calls = []

    async def answer(*args, **kwargs):
        calls.append(kwargs)
        return _result()

    monkeypatch.setattr(
        "app.rag.orchestration.answer_from_sources", answer,
    )
    async def forbidden_legacy(**kwargs):
        raise AssertionError("Enabled V2 must not bypass grounding")
    monkeypatch.setattr(chat.rag_service, "generate_response", forbidden_legacy)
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
            "text": "Why does it allow slack?", "model": model,
            "document_ids": ["doc"], "level_up_mode": True,
            "study_mode": "socratic", "answer_length": "concise",
            "custom_instructions": "  Use a numbered list.  ",
            "recent_questions": ["What is a soft margin?"],
        })
        assert response.status_code == 200, response.text
        payload = response.json()
        assert payload["citations"][0]["id"] == "E1"
        assert payload["blocks"][0]["citation_ids"] == [payload["sources"][0]["evidence_id"]]
        assert calls[0]["document_ids"] == ["doc"] and calls[0]["level_up"] is True
        assert calls[0]["owner_id"] == "alice"
        assert calls[0]["study_mode"] == "socratic"
        assert calls[0]["answer_length"] == "concise"
        assert calls[0]["custom_instructions"] == "Use a numbered list."
        assert calls[0]["recent_questions"] == ["What is a soft margin?"]
        assert calls[0]["comparison_enabled"] is True

        web = client.post("/api/chat", json={
            "text": "q", "model": model, "use_web_search": True,
        })
        assert web.status_code == 422
        assert web.json()["detail"]["error"] == "external_search_unavailable"


@pytest.mark.parametrize("questions", [
    None, "earlier question", ["q"] * 4, [""], ["   "], ["x" * 2001], [123],
])
def test_recent_questions_reject_invalid_or_unbounded_context(questions):
    with pytest.raises(ValidationError):
        ChatMessage(text="Why?", recent_questions=questions)


def test_recent_questions_are_optional_and_trimmed():
    assert ChatMessage(text="Explain margins").recent_questions == []
    assert ChatMessage(text="Why?", recent_questions=["  Explain margins  "]).recent_questions == [
        "Explain margins",
    ]


@pytest.mark.parametrize("v2_enabled,chat_enabled", [(False, True), (True, False)])
@pytest.mark.parametrize("model", OPENROUTER_MODELS)
@pytest.mark.parametrize("planning", [False, True])
def test_legacy_chat_respects_history_opt_in_without_constructing_runtime(
    monkeypatch, v2_enabled, chat_enabled, model, planning,
):
    monkeypatch.setattr(runtime_module.config, "RAG_V2_ENABLED", v2_enabled)
    monkeypatch.setattr(runtime_module.config, "RAG_V2_CHAT_ENABLED", chat_enabled)
    monkeypatch.setattr(runtime_module.config, "RAG_V2_PLANNING_ENABLED", planning)
    calls = []

    def forbidden_runtime():
        raise AssertionError("Disabled V2 must not construct a runtime")

    async def legacy(**kwargs):
        calls.append(kwargs)
        return {"blocks": [{"type": "text", "value": "Legacy answer."}]}

    monkeypatch.setattr(runtime_module, "get_runtime", forbidden_runtime)
    monkeypatch.setattr(chat.rag_service, "generate_response", legacy)
    app = FastAPI()
    app.include_router(chat.router, prefix="/api")

    async def current_user():
        return {"uid": "alice"}

    app.dependency_overrides[get_current_user] = current_user
    with TestClient(app) as client:
        response = client.post("/api/chat", json={
            "text": "Why?", "model": model, "document_ids": ["doc"],
            "study_mode": "learning_guide", "answer_length": "detailed",
            "custom_instructions": "  Use step headings.  ",
            "recent_questions": ["Private previous question."],
        })
    assert response.status_code == 200, response.text
    assert response.json()["blocks"][0]["value"] == "Legacy answer."
    assert len(calls) == 1
    assert calls[0]["user_id"] == "alice" and calls[0]["document_ids"] == ["doc"]
    assert calls[0]["study_mode"] == "learning_guide"
    assert calls[0]["answer_length"] == "detailed"
    assert calls[0]["custom_instructions"] == "Use step headings."
    assert calls[0]["recent_questions"] == (["Private previous question."] if planning else ())


def test_planning_disabled_does_not_forward_history(monkeypatch):
    monkeypatch.setattr(runtime_module.config, "RAG_V2_ENABLED", True)
    monkeypatch.setattr(runtime_module.config, "RAG_V2_STUDY_ENABLED", True)
    monkeypatch.setattr(runtime_module.config, "RAG_V2_DATABASE_URL", "postgresql://mock.invalid/test")
    monkeypatch.setattr(runtime_module.config, "RAG_V2_CHAT_ENABLED", True)
    monkeypatch.setattr(runtime_module.config, "RAG_V2_PLANNING_ENABLED", False, raising=False)
    calls = []

    async def answer(*args, **kwargs):
        calls.append(kwargs)
        return _result()

    monkeypatch.setattr("app.rag.orchestration.answer_from_sources", answer)
    monkeypatch.setattr(
        runtime_module, "get_runtime",
        lambda: SimpleNamespace(storage=object(), embeddings=object(), tokenizer=object()),
    )
    app = FastAPI()
    app.include_router(chat.router, prefix="/api")

    async def current_user():
        return {"uid": "alice"}

    app.dependency_overrides[get_current_user] = current_user
    with TestClient(app) as client:
        response = client.post("/api/chat", json={
            "text": "Why?", "document_ids": ["doc"],
            "recent_questions": ["Private previous question."],
        })
    assert response.status_code == 200, response.text
    assert not calls[0].get("recent_questions")
    assert calls[0]["comparison_enabled"] is False


def test_runtime_flag_check_does_not_construct_runtime_when_off(monkeypatch):
    monkeypatch.setattr(runtime_module.config, "RAG_V2_ENABLED", False)
    runtime_module.reset_runtime()
    assert runtime_module.get_runtime() is None


def test_chat_style_defaults_are_additive_and_trimmed():
    defaults = ChatMessage(text="Explain margins")
    assert defaults.study_mode == "default"
    assert defaults.answer_length == "standard"
    assert defaults.custom_instructions is None
    styled = ChatMessage(
        text="Explain margins", study_mode="learning_guide",
        answer_length="detailed", custom_instructions="  Use a table.  ",
    )
    assert (styled.study_mode, styled.answer_length, styled.custom_instructions) == (
        "learning_guide", "detailed", "Use a table.",
    )
    assert ChatMessage(text="Explain margins", custom_instructions="   ").custom_instructions is None


@pytest.mark.parametrize("field,value", [
    ("study_mode", "exam"),
    ("study_mode", None),
    ("answer_length", "huge"),
    ("answer_length", None),
    ("custom_instructions", "x" * 401),
    ("custom_instructions", 7),
    ("custom_instructions", ["Use bullets"]),
    ("custom_instructions", "Use bullets\x00"),
    ("custom_instructions", "Use bullets\x7f"),
])
def test_chat_style_rejects_invalid_or_unbounded_values(field, value):
    with pytest.raises(ValidationError):
        ChatMessage(text="Explain margins", **{field: value})
