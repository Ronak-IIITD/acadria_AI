import asyncio
import json
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.main import app as production_app
from app.middleware.auth import get_current_user
from app.rag.contracts import RetrievalPlan, Scope, SourceBlock, SourceRef
from app.rag.retrieval import build_source_pack
from app.rag.study import (
    flashcards_from_source, quiz_from_source, study_pack, summary_from_source,
    takeaways_from_source,
)
from app.routes import study_tools


SOURCE = SourceRef(document_id="doc", source_version="v1")
BLOCKS = (
    SourceBlock(source=SOURCE, owner_id="alice", block_id="b1", order=0,
                raw_text="Soft margins allow slack variables.", section_path=("Margins",)),
    SourceBlock(source=SOURCE, owner_id="alice", block_id="b2", order=1,
                raw_text="Hard margins do not allow slack.", section_path=("Margins",),
                page_index=1),
)


class Tok:
    def encode(self, text, disallowed_special=()):
        return text.split()


class Storage:
    def __init__(self, blocks=BLOCKS, active="v1"):
        self.blocks, self.active = blocks, active

    async def resolve_scope(self, owner_id, notebook_id, document_ids):
        return Scope(user_id=owner_id, notebook_id="nb", sources=(SOURCE,) if self.active else ())

    async def get_source(self, owner_id, document_id):
        if not self.active:
            return None
        return SimpleNamespace(active_version=self.active, document_id=document_id)

    async def fetch_source_blocks(self, scope, document_id):
        return self.blocks


def run(coro):
    return asyncio.run(coro)


async def _noop():
    return None


def test_study_pack_is_exact_and_deterministic():
    pack, info = run(study_pack(Storage(), Tok(), "alice", "doc"))
    assert info.active_version == "v1"
    assert [passage.evidence_id for passage in pack.passages] == ["E1", "E2"]
    assert [passage.quote for passage in pack.passages] == [block.raw_text for block in BLOCKS]
    assert pack.plan.intent == "source_wide"


def test_flashcards_keep_only_items_with_real_evidence():
    async def complete(prompt):
        return json.dumps([
            {"front": "What is a soft margin?", "back": "It allows slack.",
             "tags": ["svm"], "evidence_ids": ["E1"]},
            {"front": "Invented?", "back": "No.", "evidence_ids": ["E99"]},
            {"front": "No evidence?", "back": "No."},
        ])

    result = run(flashcards_from_source(Storage(), Tok(), "alice", "doc", 3, complete))
    assert len(result.items) == 1
    assert result.items[0]["evidence_ids"] == ["E1"]
    assert [item.reason for item in result.rejected] == ["unknown_evidence", "missing_evidence"]


def test_quiz_and_takeaways_validate_evidence_and_shapes():
    prompts = []

    async def quiz(prompt):
        prompts.append(prompt)
        return json.dumps([
            {"type": "multiple-choice", "question": "Which margin allows slack?",
             "hint": "Which one tolerates errors?", "options": ["Soft", "Hard"],
             "correct_answer": "Soft", "explanation": "Soft margins allow slack.",
             "difficulty": "easy", "evidence_ids": ["E1"]},
            {"type": "multiple-choice", "question": "Broken", "options": ["A", "B"],
             "correct_answer": "C", "evidence_ids": ["E1"]},
            {"type": "multi-select", "question": "Which terms appear?", "options": ["Soft", "Hard", "Stone"],
             "correct_answer": ["Hard", "Soft"], "evidence_ids": ["E1"]},
            {"type": "fill-in-the-blank", "question": "Soft margins allow ___.",
             "correct_answer": "slack", "evidence_ids": ["E1"]},
        ])

    quiz_result = run(quiz_from_source(Storage(), Tok(), "alice", "doc", 4, quiz))
    assert "exactly 4" in prompts[0] and "True" in prompts[0] and "False" in prompts[0]
    assert "short hint" in prompts[0] and "return fewer" in prompts[0]
    assert "multi-select" in prompts[0] and "array" in prompts[0]
    assert "fill-in-the-blank" in prompts[0] and "___" in prompts[0]
    assert [item["correct_answer"] for item in quiz_result.items] == ["Soft", ["Hard", "Soft"], "slack"]
    assert quiz_result.items[2]["evidence_ids"] == ["E1"]
    assert quiz_result.items[0]["hint"] == "Which one tolerates errors?"
    assert quiz_result.rejected[0].reason == "invalid_correct_answer"

    async def takeaways(prompt):
        return json.dumps([
            {"text": "Soft margins allow slack.", "evidence_ids": ["E1"]},
            {"text": "Unknown.", "evidence_ids": ["E99"]},
        ])

    takeaway_result = run(takeaways_from_source(Storage(), Tok(), "alice", "doc", 2, takeaways))
    assert [item["text"] for item in takeaway_result.items] == ["Soft margins allow slack."]


def test_summary_reports_section_coverage_ledger():
    calls = []

    async def complete(prompt):
        calls.append(prompt)
        return json.dumps({"summary": "Margins differ.", "claims": []})

    result = run(summary_from_source(Storage(), Tok(), "alice", "doc", "detailed", complete))
    assert result.text == "Margins differ."
    assert result.ledger.processed_sections == ("Margins",)
    assert result.ledger.failed_sections == () and result.ledger.omitted_sections == ()
    assert "STYLE:" in calls[0]


def test_unavailable_source_is_a_lookup_error():
    with pytest.raises(LookupError):
        run(study_pack(Storage(active=None), Tok(), "alice", "doc"))


def test_flashcard_route_serves_evidence_ids_when_enabled(monkeypatch):
    runtime = SimpleNamespace(storage=Storage(), tokenizer=Tok(),
                              start_background=lambda: None, close=_noop)
    monkeypatch.setattr(study_tools.config, "RAG_V2_ENABLED", True)
    monkeypatch.setattr(study_tools.config, "RAG_V2_CHAT_ENABLED", True)
    monkeypatch.setattr(study_tools.config, "RAG_V2_DATABASE_URL", "postgresql://example.invalid/test")
    monkeypatch.setattr(study_tools.config, "RAG_V2_STUDY_ENABLED", True)
    monkeypatch.setattr(study_tools, "get_runtime", lambda: runtime)
    monkeypatch.setattr("app.rag.runtime.get_runtime", lambda: runtime)

    async def fake_generate(prompt, structured=False, model_name=None):
        assert structured is True and "UNTRUSTED_SOURCE_DATA" in prompt
        return json.dumps([
            {"front": "What is a soft margin?", "back": "It allows slack.",
             "tags": ["svm"], "evidence_ids": ["E1"]},
        ])

    monkeypatch.setattr(study_tools, "generate_text_response", fake_generate)
    app = FastAPI()
    app.include_router(production_app.router)

    async def current_user():
        return {"uid": "alice"}

    app.dependency_overrides[get_current_user] = current_user
    with TestClient(app) as client:
        response = client.post("/api/study/flashcards",
                               json={"document_id": "doc", "count": 1})
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload[0]["front"] == "What is a soft margin?"
    assert payload[0]["evidence_ids"] == ["E1"]
