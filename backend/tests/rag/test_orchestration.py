import asyncio
import json
from pathlib import Path

import pytest

from app.rag.contracts import (
    AnswerStatus, Candidate, ChunkSpan, CoverageReport, IndexedChunk, ParsedDocument, QueryEmbedding,
    Scope, SourceBlock, SourceInfo, SourceRef, VersionMetadata,
)
from app.rag.orchestration import answer_from_sources, build_completion
from app.rag.retrieval import HybridResult


SOURCE = SourceRef(document_id="doc", source_version="v1")
METADATA = VersionMetadata(
    source=SOURCE, filename="notes.pdf", mime_type="application/pdf", byte_size=10,
    content_sha256="a" * 64, index_config_sha256="b" * 64, parser_version="p",
    chunker_version="c", tokenizer_id="t", embedding_model="models/embed",
)
BLOCK = SourceBlock(source=SOURCE, owner_id="alice", block_id="b1",
                    raw_text="Soft margins allow slack variables.", order=0,
                    page_index=6, page_label="7")
SPAN = ChunkSpan(source=SOURCE, block_id="b1", char_start=0, char_end=35)
PARENT = IndexedChunk(chunk_id="p1", source=SOURCE, kind="parent", spans=(SPAN,),
                      retrieval_text="parent", token_count=6)
CHILD = IndexedChunk(chunk_id="c1", source=SOURCE, parent_id="p1", kind="child",
                     spans=(SPAN,), retrieval_text="child", token_count=6)
HARD_TEXT = "Hard margins require no slack."
BLOCK2 = SourceBlock(source=SOURCE, owner_id="alice", block_id="b2", raw_text=HARD_TEXT,
                     order=1, page_index=7, page_label="8")
SPAN2 = ChunkSpan(source=SOURCE, block_id="b2", char_start=0, char_end=len(HARD_TEXT))
ORIGINAL_TEXT = "Only the original search returns this."
BLOCK3 = SourceBlock(source=SOURCE, owner_id="alice", block_id="b3", raw_text=ORIGINAL_TEXT,
                     order=2, page_index=8, page_label="9")
SPAN3 = ChunkSpan(source=SOURCE, block_id="b3", char_start=0, char_end=len(ORIGINAL_TEXT))


class Tok:
    def encode(self, text, disallowed_special=()):
        return text.split()


class Storage:
    def __init__(self, scope=None, source_info=None):
        self.scope = scope if scope is not None else Scope(
            user_id="alice", notebook_id="nb", sources=(SOURCE,),
        )
        self.source_info = source_info if source_info is not None else SourceInfo(
            document_id="doc", owner_id="alice", notebook_id="nb", state="ready",
            active_version="v1", desired_version="v1", metadata=METADATA,
            storage_ref="ref", created_at="2026-01-01T00:00:00Z", chunk_count=1,
            coverage=CoverageReport(unit_type="page", unit_count=1, extracted_units=(0,)),
        )
        self.calls = []

    async def resolve_scope(self, owner_id, notebook_id, document_ids):
        self.calls.append(("resolve", document_ids))
        return self.scope

    async def get_source(self, owner_id, document_id):
        return self.source_info if document_id == "doc" else None

    async def search_lexical(self, scope, query, k):
        from app.rag.contracts import Candidate
        return (Candidate(chunk_id="c1", source=SOURCE, spans=(SPAN,), lexical_score=1,
                          lexical_rank=1),)

    async def search_dense(self, scope, vector, k):
        return ()

    async def fetch_chunks(self, scope, chunk_ids):
        return tuple(chunk for chunk in (PARENT, CHILD) if chunk.chunk_id in chunk_ids)

    async def fetch_blocks(self, scope, block_ids):
        return (BLOCK,) if "b1" in block_ids else ()


class PairStorage(Storage):
    """Two independently packed blocks inside the same authorized source."""

    def __init__(self):
        super().__init__()
        self.chunks = (
            IndexedChunk(chunk_id="c1", source=SOURCE, kind="parent", spans=(SPAN,),
                         retrieval_text="soft margins", token_count=3),
            IndexedChunk(chunk_id="c2", source=SOURCE, kind="parent", spans=(SPAN2,),
                         retrieval_text="hard margins", token_count=4),
            IndexedChunk(chunk_id="c3", source=SOURCE, kind="parent", spans=(SPAN3,),
                         retrieval_text="original only", token_count=5),
        )
        self.blocks = (BLOCK, BLOCK2, BLOCK3)

    async def fetch_chunks(self, scope, chunk_ids):
        return tuple(chunk for chunk in self.chunks if chunk.chunk_id in chunk_ids)

    async def fetch_blocks(self, scope, block_ids):
        return tuple(block for block in self.blocks if block.block_id in block_ids)


def candidate(chunk_id, span):
    return Candidate(chunk_id=chunk_id, source=SOURCE, spans=(span,))


class Embeddings:
    def __init__(self, vector=True):
        self.vector = vector
        self.calls = []

    async def embed_query(self, query, metadata):
        self.calls.append(query)
        if not self.vector:
            return None
        return QueryEmbedding(model_id=metadata.embedding_model, vector=(1.0,) + (0.0,) * 767)


def complete_with(blocks):
    calls = []

    async def complete(prompt):
        calls.append(prompt)
        return json.dumps({"blocks": blocks})

    return complete, calls


def run(coro):
    return asyncio.run(coro)


def test_answer_uses_server_scope_and_resolves_filename_and_page():
    complete, calls = complete_with([
        {"type": "text", "value": "A soft margin allows slack.", "citation_ids": ["E1"]},
    ])
    result = run(answer_from_sources(
        Storage(), Embeddings(), Tok(), query="Explain soft margins", owner_id="alice",
        document_ids=["doc"], complete=complete,
    ))
    assert len(calls) == 1
    assert result.answer.status is AnswerStatus.ANSWERED
    assert result.filenames == {"doc": "notes.pdf"}
    citation = result.answer.citations[0]
    assert citation.page_index == 6 and citation.page_label == "7"
    assert citation.quote == BLOCK.raw_text


@pytest.mark.parametrize("selection", [None, []])
def test_empty_selection_abstains_without_storage_embedding_or_provider(selection):
    storage = Storage()
    embeddings = Embeddings()
    complete, calls = complete_with([])

    result = run(answer_from_sources(
        storage, embeddings, Tok(), query="q", owner_id="alice",
        document_ids=selection, complete=complete,
    ))
    assert result.scope == Scope(user_id="alice")
    assert result.answer.status is AnswerStatus.INSUFFICIENT_EVIDENCE
    assert result.answer.limitations == ("no_selected_sources",)
    assert embeddings.calls == [] and calls == []
    assert storage.calls == []


def test_missing_query_embedding_degrades_to_lexical_without_abstaining():
    complete, calls = complete_with([
        {"type": "text", "value": "A soft margin allows slack.", "citation_ids": ["E1"]},
    ])
    result = run(answer_from_sources(
        Storage(), Embeddings(vector=False), Tok(), query="soft margin", owner_id="alice",
        document_ids=["doc"], complete=complete,
    ))
    assert len(calls) == 1
    assert "dense_unavailable" in result.answer.limitations


def test_unavailable_selected_source_is_explicit():
    storage = Storage()
    storage.source_info = None
    complete, calls = complete_with([])
    result = run(answer_from_sources(
        storage, Embeddings(), Tok(), query="q", owner_id="alice",
        document_ids=["doc"], complete=complete,
    ))
    assert result.answer.status is AnswerStatus.INSUFFICIENT_EVIDENCE
    assert result.answer.limitations == ("selected_sources_unavailable",)
    assert calls == []


def test_completion_adapter_uses_selected_openrouter_model(monkeypatch):
    from app.services import openrouter_service

    async def complete(model, prompt, *, reasoning):
        assert model == openrouter_service.OPENROUTER_MODELS[1]
        assert prompt == "prompt" and reasoning is False
        return '{"blocks":[]}'

    monkeypatch.setattr(openrouter_service, "generate_openrouter_answer", complete)
    adapter = build_completion(openrouter_service.OPENROUTER_MODELS[1])
    assert run(adapter("prompt")) == '{"blocks":[]}'


def contextual_complete(rewrite="Why do soft margins work?"):
    prompts = []

    async def complete(prompt):
        prompts.append(prompt)
        if len(prompts) == 1:
            return json.dumps({"standalone_query": rewrite})
        return json.dumps({"blocks": [
            {"type": "text", "value": "They allow slack.", "citation_ids": ["E1"]},
        ]})

    return complete, prompts


def test_follow_up_keeps_original_retrieval_and_scopes_rewrite_with_rank_fusion(monkeypatch):
    import app.rag.orchestration as orchestration

    storage, embeddings = Storage(), Embeddings()
    complete, prompts = contextual_complete()
    searches, packed = [], []
    a = Candidate(chunk_id="a", source=SOURCE, spans=(SPAN,), fused_score=99999)
    b = Candidate(chunk_id="b", source=SOURCE, spans=(SPAN,), fused_score=-99999)
    c = Candidate(chunk_id="c", source=SOURCE, spans=(SPAN,), fused_score=9999999)
    real_pack = orchestration.build_evidence_pack

    async def search(store, scope, query, embedding):
        assert store is storage and scope is storage.scope
        searches.append(query)
        return HybridResult(candidates=(a, b) if len(searches) == 1 else (b, c),
                            degraded_reasons=("lexical_unavailable",) if len(searches) == 2 else ())

    async def capture_pack(store, scope, plan, candidates, **kwargs):
        packed.append((plan, candidates))
        return await real_pack(store, scope, plan, candidates, **kwargs)

    monkeypatch.setattr(orchestration, "hybrid_search", search)
    monkeypatch.setattr(orchestration, "build_evidence_pack", capture_pack)
    result = run(answer_from_sources(
        storage, embeddings, Tok(), query="Why does it work?", owner_id="alice",
        document_ids=["doc"], complete=complete, recent_questions=("Explain soft margins",),
    ))
    assert searches == embeddings.calls == ["Why does it work?", "Why do soft margins work?"]
    assert len(prompts) == 2 and result.answer.status is AnswerStatus.ANSWERED
    assert "lexical_unavailable" in result.answer.limitations
    plan, candidates = packed[0]
    assert plan.original_query == "Why does it work?" and plan.intent == "follow_up"
    assert [item.chunk_id for item in candidates] == ["b", "a", "c"]
    assert len(result.answer.citations) == 1
    assert "QUESTION: Why does it work?" in prompts[-1]
    assert BLOCK.raw_text not in prompts[0] and METADATA.filename not in prompts[0]


def test_frozen_dijkstra_follow_up_retrieves_original_and_standalone_queries(monkeypatch):
    import app.rag.orchestration as orchestration

    fixture = json.loads(
        (Path(__file__).resolve().parents[3] / "evals/fixtures/academic_seed.json").read_text()
    )
    case = next(case for case in fixture["cases"] if case["id"] == "follow-up")
    history = tuple(turn["content"] for turn in case["conversation"] if turn["role"] == "user")
    rewrite = "What restriction does Dijkstra require for shortest paths?"
    storage, embeddings = Storage(), Embeddings()
    searches, prompts = [], []

    async def search(store, scope, query, embedding):
        assert store is storage and scope is storage.scope
        searches.append(query)
        return HybridResult(candidates=())

    async def complete(prompt):
        prompts.append(prompt)
        return json.dumps({"standalone_query": rewrite})

    monkeypatch.setattr(orchestration, "hybrid_search", search)
    result = run(answer_from_sources(
        storage, embeddings, Tok(), query=case["question"], owner_id="alice",
        document_ids=["doc"], complete=complete, recent_questions=history,
    ))
    assert searches == embeddings.calls == ["What was that restriction?", rewrite]
    assert result.answer.status is AnswerStatus.INSUFFICIENT_EVIDENCE
    assert len(prompts) == 1 and case["conversation"][1]["content"] not in prompts[0]


@pytest.mark.parametrize("query,history", [
    ("Explain soft margins", ("What is an SVM?",)),
    ("Explain it", ()),
])
def test_simple_and_no_history_keep_single_original_query_path(query, history):
    embeddings = Embeddings()
    complete, prompts = complete_with([
        {"type": "text", "value": "Slack is allowed.", "citation_ids": ["E1"]},
    ])
    result = run(answer_from_sources(
        Storage(), embeddings, Tok(), query=query, owner_id="alice",
        document_ids=["doc"], complete=complete, recent_questions=history,
    ))
    assert result.answer.status is AnswerStatus.ANSWERED
    assert embeddings.calls == [query] and len(prompts) == 1


@pytest.mark.parametrize("missing_metadata", [False, True])
def test_no_active_sources_never_call_planner(missing_metadata):
    storage = Storage()
    if missing_metadata:
        storage.source_info = None
    else:
        storage.scope = Scope(user_id="alice")
    embeddings = Embeddings()
    complete, prompts = contextual_complete()
    result = run(answer_from_sources(
        storage, embeddings, Tok(), query="Explain it", owner_id="alice",
        document_ids=["doc"], complete=complete, recent_questions=("Soft margins",),
    ))
    assert result.answer.status is AnswerStatus.INSUFFICIENT_EVIDENCE
    assert prompts == [] and embeddings.calls == []


@pytest.mark.parametrize("stage", ["embedding", "retrieval"])
def test_supplemental_failure_preserves_original_results_and_is_sanitized(monkeypatch, stage):
    import app.rag.orchestration as orchestration

    embeddings = Embeddings()
    original_embed = embeddings.embed_query
    original_search = orchestration.hybrid_search
    complete, prompts = contextual_complete()

    async def embed(query, metadata):
        if stage == "embedding" and query != "Explain it":
            raise RuntimeError("PRIVATE")
        return await original_embed(query, metadata)

    async def search(storage, scope, query, embedding):
        if stage == "retrieval" and query != "Explain it":
            raise RuntimeError("PRIVATE")
        return await original_search(storage, scope, query, embedding)

    monkeypatch.setattr(embeddings, "embed_query", embed)
    monkeypatch.setattr(orchestration, "hybrid_search", search)
    result = run(answer_from_sources(
        Storage(), embeddings, Tok(), query="Explain it", owner_id="alice",
        document_ids=["doc"], complete=complete, recent_questions=("Soft margins",),
    ))
    assert result.answer.status is AnswerStatus.ANSWERED and len(result.answer.citations) == 1
    assert "follow_up_retrieval_unavailable" in result.answer.limitations
    assert "PRIVATE" not in str(result) and len(prompts) == 2


@pytest.mark.parametrize("stage", ["embedding", "retrieval"])
def test_hanging_supplemental_retrieval_times_out_and_keeps_original_evidence(monkeypatch, stage):
    import app.rag.orchestration as orchestration

    embeddings = Embeddings()
    original_embed = embeddings.embed_query
    original_search = orchestration.hybrid_search
    complete, prompts = contextual_complete()
    cancelled = []

    async def hang():
        try:
            await asyncio.Event().wait()
        finally:
            cancelled.append(stage)

    async def embed(query, metadata):
        if stage == "embedding" and query != "Explain it":
            await hang()
        return await original_embed(query, metadata)

    async def search(storage, scope, query, embedding):
        if stage == "retrieval" and query != "Explain it":
            await hang()
        return await original_search(storage, scope, query, embedding)

    monkeypatch.setattr(
        orchestration, "FOLLOW_UP_RETRIEVAL_TIMEOUT_SECONDS", 0.01, raising=False,
    )
    monkeypatch.setattr(embeddings, "embed_query", embed)
    monkeypatch.setattr(orchestration, "hybrid_search", search)
    result = run(asyncio.wait_for(answer_from_sources(
        Storage(), embeddings, Tok(), query="Explain it", owner_id="alice",
        document_ids=["doc"], complete=complete, recent_questions=("Soft margins",),
    ), timeout=0.5))
    assert result.answer.status is AnswerStatus.ANSWERED
    assert len(result.answer.citations) == 1 and result.answer.citations[0].quote == BLOCK.raw_text
    assert "follow_up_retrieval_timeout" in result.answer.limitations
    assert "follow_up_retrieval_unavailable" not in result.answer.limitations
    assert cancelled == [stage] and len(prompts) == 2


def test_identical_rewrite_does_not_duplicate_embedding_or_search():
    complete, prompts = contextual_complete("  EXPLAIN  it ")
    embeddings = Embeddings()
    result = run(answer_from_sources(
        Storage(), embeddings, Tok(), query="Explain it", owner_id="alice",
        document_ids=["doc"], complete=complete, recent_questions=("Soft margins",),
    ))
    assert result.answer.status is AnswerStatus.ANSWERED
    assert embeddings.calls == ["Explain it"] and len(prompts) == 2


def test_planning_failures_survive_empty_evidence(monkeypatch):
    import app.rag.orchestration as orchestration

    prompts = []

    async def invalid(prompt):
        prompts.append(prompt)
        return "PRIVATE INVALID RESPONSE"

    async def empty(*args):
        return HybridResult(candidates=(), degraded_reasons=("dense_unavailable",))

    monkeypatch.setattr(orchestration, "hybrid_search", empty)
    result = run(answer_from_sources(
        Storage(), Embeddings(), Tok(), query="Explain it", owner_id="alice",
        document_ids=["doc"], complete=invalid, recent_questions=("Soft margins",),
    ))
    assert len(prompts) == 1 and result.answer.status is AnswerStatus.INSUFFICIENT_EVIDENCE
    assert "planning_invalid_response" in result.answer.limitations
    assert "dense_unavailable" in result.answer.limitations
    assert "PRIVATE" not in str(result)


@pytest.mark.parametrize("stage", ["planning", "embedding", "retrieval"])
def test_follow_up_cancellation_propagates(monkeypatch, stage):
    import app.rag.orchestration as orchestration

    complete, _ = contextual_complete()
    embeddings = Embeddings()
    original_embed = embeddings.embed_query
    original_search = orchestration.hybrid_search

    async def cancelled(prompt):
        raise asyncio.CancelledError()

    async def embed(query, metadata):
        if query != "Explain it":
            raise asyncio.CancelledError()
        return await original_embed(query, metadata)

    async def search(storage, scope, query, embedding):
        if query != "Explain it":
            raise asyncio.CancelledError()
        return await original_search(storage, scope, query, embedding)

    if stage == "planning":
        complete = cancelled
    elif stage == "embedding":
        monkeypatch.setattr(embeddings, "embed_query", embed)
    else:
        monkeypatch.setattr(orchestration, "hybrid_search", search)
    with pytest.raises(asyncio.CancelledError):
        run(answer_from_sources(
            Storage(), embeddings, Tok(), query="Explain it", owner_id="alice",
            document_ids=["doc"], complete=complete, recent_questions=("Soft margins",),
        ))


COMPARE_QUERY = "Compare hard margins and soft margins"


def test_comparison_decomposition_is_off_by_default(monkeypatch):
    import app.rag.orchestration as orchestration

    storage, embeddings = PairStorage(), Embeddings()
    searches = []

    async def search(store, scope, query, embedding):
        assert store is storage and scope is storage.scope
        searches.append(query)
        return HybridResult(candidates=(candidate("c1", SPAN),))

    complete, _ = complete_with([
        {"type": "text", "value": "Soft margins allow slack.", "citation_ids": ["E1"]},
    ])
    monkeypatch.setattr(orchestration, "hybrid_search", search)
    result = run(answer_from_sources(
        storage, embeddings, Tok(), query=COMPARE_QUERY, owner_id="alice",
        document_ids=["doc"], complete=complete,
    ))
    assert searches == embeddings.calls == [COMPARE_QUERY]
    assert result.answer.status is AnswerStatus.ANSWERED
    assert not any(value.startswith("comparison_") for value in result.answer.limitations)


def test_enabled_comparison_searches_both_sides_within_scope_and_packs_both(monkeypatch):
    import app.rag.orchestration as orchestration

    storage, embeddings = PairStorage(), Embeddings()
    searches, packs = [], []
    real_pack = orchestration.build_evidence_pack

    async def search(store, scope, query, embedding):
        assert store is storage and scope is storage.scope
        searches.append(query)
        if query == "hard margins":
            return HybridResult(candidates=(candidate("c2", SPAN2),))
        if query == "soft margins":
            return HybridResult(candidates=(candidate("c1", SPAN),))
        return HybridResult(candidates=(candidate("c1", SPAN), candidate("c3", SPAN3)))

    async def capture(store, scope, plan, candidates, **kwargs):
        pack = await real_pack(store, scope, plan, candidates, **kwargs)
        packs.append(pack)
        return pack

    complete, prompts = complete_with([
        {"type": "text", "value": "Hard margins allow no slack.", "citation_ids": ["E1"]},
    ])
    monkeypatch.setattr(orchestration, "hybrid_search", search)
    monkeypatch.setattr(orchestration, "build_evidence_pack", capture)
    result = run(answer_from_sources(
        storage, embeddings, Tok(), query=COMPARE_QUERY, owner_id="alice",
        document_ids=["doc"], complete=complete, comparison_enabled=True,
    ))
    assert searches == embeddings.calls == [COMPARE_QUERY, "hard margins", "soft margins"]
    assert len(prompts) == 1 and result.answer.status is AnswerStatus.ANSWERED
    pack = packs[0]
    assert pack.plan.intent == "compare" and pack.plan.original_query == COMPARE_QUERY
    assert pack.plan.subqueries == ("hard margins", "soft margins")
    assert {passage.quote for passage in pack.passages} == {
        BLOCK.raw_text, HARD_TEXT, ORIGINAL_TEXT,
    }
    assert result.answer.citations[0].quote == HARD_TEXT
    assert [passage.quote for passage in pack.passages] == [
        HARD_TEXT, BLOCK.raw_text, ORIGINAL_TEXT,
    ]
    assert "comparison_side_uncovered" not in result.answer.limitations


def test_compare_side_without_candidates_is_explicit(monkeypatch):
    import app.rag.orchestration as orchestration

    storage, embeddings = PairStorage(), Embeddings()

    async def search(store, scope, query, embedding):
        if query == "hard margins":
            return HybridResult(candidates=())
        if query == "soft margins":
            return HybridResult(candidates=(candidate("c2", SPAN2),))
        return HybridResult(candidates=(candidate("c1", SPAN),))

    complete, _ = complete_with([
        {"type": "text", "value": "Margins differ.", "citation_ids": ["E1"]},
    ])
    monkeypatch.setattr(orchestration, "hybrid_search", search)
    result = run(answer_from_sources(
        storage, embeddings, Tok(), query=COMPARE_QUERY, owner_id="alice",
        document_ids=["doc"], complete=complete, comparison_enabled=True,
    ))
    assert result.answer.status is AnswerStatus.ANSWERED
    assert "comparison_side_uncovered" in result.answer.limitations
    assert result.answer.citations[0].quote == HARD_TEXT


@pytest.mark.parametrize("stage", ["embedding", "retrieval"])
def test_comparison_timeout_preserves_original_evidence(monkeypatch, stage):
    import app.rag.orchestration as orchestration

    storage, embeddings = PairStorage(), Embeddings()
    original_embed = embeddings.embed_query

    async def hang():
        await asyncio.Event().wait()

    async def embed(query, metadata):
        if stage == "embedding" and query != COMPARE_QUERY:
            await hang()
        return await original_embed(query, metadata)

    async def search(store, scope, query, embedding):
        if stage == "retrieval" and query != COMPARE_QUERY:
            await hang()
        return HybridResult(candidates=(candidate("c1", SPAN),))

    complete, prompts = complete_with([
        {"type": "text", "value": "Soft margins allow slack.", "citation_ids": ["E1"]},
    ])
    monkeypatch.setattr(orchestration, "FOLLOW_UP_RETRIEVAL_TIMEOUT_SECONDS", 0.01)
    monkeypatch.setattr(embeddings, "embed_query", embed)
    monkeypatch.setattr(orchestration, "hybrid_search", search)
    result = run(asyncio.wait_for(answer_from_sources(
        storage, embeddings, Tok(), query=COMPARE_QUERY, owner_id="alice",
        document_ids=["doc"], complete=complete, comparison_enabled=True,
    ), timeout=0.5))
    assert result.answer.status is AnswerStatus.ANSWERED
    assert result.answer.citations[0].quote == BLOCK.raw_text
    assert "comparison_retrieval_timeout" in result.answer.limitations
    assert "comparison_retrieval_unavailable" not in result.answer.limitations
    assert len(prompts) == 1


def test_comparison_deadline_covers_second_side(monkeypatch):
    import app.rag.orchestration as orchestration

    storage, embeddings = PairStorage(), Embeddings()

    async def hang():
        await asyncio.Event().wait()

    async def search(store, scope, query, embedding):
        if query == "soft margins":
            await hang()
        if query == "hard margins":
            return HybridResult(candidates=(candidate("c2", SPAN2),))
        return HybridResult(candidates=(candidate("c1", SPAN),))

    complete, prompts = complete_with([
        {"type": "text", "value": "Soft margins allow slack.", "citation_ids": ["E1"]},
    ])
    monkeypatch.setattr(orchestration, "FOLLOW_UP_RETRIEVAL_TIMEOUT_SECONDS", 0.01)
    monkeypatch.setattr(orchestration, "hybrid_search", search)
    result = run(asyncio.wait_for(answer_from_sources(
        storage, embeddings, Tok(), query=COMPARE_QUERY, owner_id="alice",
        document_ids=["doc"], complete=complete, comparison_enabled=True,
    ), timeout=0.5))
    assert result.answer.status is AnswerStatus.ANSWERED
    assert result.answer.citations[0].quote == BLOCK.raw_text
    assert "comparison_retrieval_timeout" in result.answer.limitations
    assert len(prompts) == 1


@pytest.mark.parametrize("stage", ["embedding", "retrieval"])
def test_comparison_failure_preserves_original_and_is_sanitized(monkeypatch, stage):
    import app.rag.orchestration as orchestration

    storage, embeddings = PairStorage(), Embeddings()
    original_embed = embeddings.embed_query

    async def embed(query, metadata):
        if stage == "embedding" and query != COMPARE_QUERY:
            raise RuntimeError("PRIVATE")
        return await original_embed(query, metadata)

    async def search(store, scope, query, embedding):
        if stage == "retrieval" and query != COMPARE_QUERY:
            raise RuntimeError("PRIVATE")
        return HybridResult(candidates=(candidate("c1", SPAN),))

    complete, prompts = complete_with([
        {"type": "text", "value": "Soft margins allow slack.", "citation_ids": ["E1"]},
    ])
    monkeypatch.setattr(embeddings, "embed_query", embed)
    monkeypatch.setattr(orchestration, "hybrid_search", search)
    result = run(answer_from_sources(
        storage, embeddings, Tok(), query=COMPARE_QUERY, owner_id="alice",
        document_ids=["doc"], complete=complete, comparison_enabled=True,
    ))
    assert result.answer.status is AnswerStatus.ANSWERED
    assert result.answer.citations[0].quote == BLOCK.raw_text
    assert "comparison_retrieval_unavailable" in result.answer.limitations
    assert "PRIVATE" not in str(result)
    assert len(prompts) == 1


def test_comparison_cancellation_propagates(monkeypatch):
    import app.rag.orchestration as orchestration

    storage, embeddings = PairStorage(), Embeddings()

    async def search(store, scope, query, embedding):
        if query != COMPARE_QUERY:
            raise asyncio.CancelledError()
        return HybridResult(candidates=(candidate("c1", SPAN),))

    complete, _ = complete_with([
        {"type": "text", "value": "Soft margins allow slack.", "citation_ids": ["E1"]},
    ])
    monkeypatch.setattr(orchestration, "hybrid_search", search)
    with pytest.raises(asyncio.CancelledError):
        run(answer_from_sources(
            storage, embeddings, Tok(), query=COMPARE_QUERY, owner_id="alice",
            document_ids=["doc"], complete=complete, comparison_enabled=True,
        ))


def test_answer_from_sources_forwarded_style_options_to_generation_prompt():
    complete, calls = complete_with([
        {"type": "text", "value": "A soft margin allows slack.", "citation_ids": ["E1"]},
    ])
    result = run(answer_from_sources(
        Storage(), Embeddings(), Tok(), query="Explain soft margins", owner_id="alice",
        document_ids=["doc"], complete=complete,
        study_mode="socratic", answer_length="concise",
        custom_instructions="Use short bullets.",
    ))
    assert result.answer.status is AnswerStatus.ANSWERED
    assert "Socratic mode" in calls[-1]
    assert "Answer length: concise" in calls[-1]
    assert json.dumps("Use short bullets.") in calls[-1]
    assert "Source-only mode" in calls[-1]
