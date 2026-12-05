import asyncio

import pytest

from app.rag.contracts import (
    Candidate, ChunkSpan, RetrievalPlan, Scope, SourceBlock, SourceRef,
)
from app.rag.errors import StorageUnavailable
from app.rag.retrieval import build_evidence_pack, hybrid_search


SOURCE_A = SourceRef(document_id="doc-a", source_version="v1")
SOURCE_B = SourceRef(document_id="doc-b", source_version="v1")


def scope():
    return Scope(user_id="alice", notebook_id="nb", sources=(SOURCE_A, SOURCE_B))


def span(source, block_id, start=0, end=5):
    return ChunkSpan(source=source, block_id=block_id, char_start=start, char_end=end)


def candidate(chunk_id, source, dense=None, lexical=None, spans=None):
    return Candidate(
        chunk_id=chunk_id, source=source, spans=spans or (span(source, chunk_id),),
        dense_score=dense, lexical_score=lexical,
    )


class FakeStorage:
    def __init__(self, dense=(), lexical=(), blocks=(), chunks=()):
        self.dense, self.lexical = dense, lexical
        self.blocks = {block.block_id: block for block in blocks}
        self.chunks = {chunk.chunk_id: chunk for chunk in chunks}
        self.calls = []

    async def search_dense(self, scope, vector, k):
        self.calls.append("dense")
        if isinstance(self.dense, Exception):
            raise self.dense
        return self.dense

    async def search_lexical(self, scope, query, k):
        self.calls.append("lexical")
        if isinstance(self.lexical, Exception):
            raise self.lexical
        return self.lexical

    async def fetch_blocks(self, scope, block_ids):
        return tuple(self.blocks[item] for item in block_ids if item in self.blocks)

    async def fetch_chunks(self, scope, chunk_ids):
        return tuple(self.chunks[item] for item in chunk_ids if item in self.chunks)


class Tok:
    def encode(self, text, disallowed_special=()):
        return text.split()


def run(coro):
    return asyncio.run(coro)


def test_rrf_is_computed_from_ranks_not_mixed_scores():
    a = candidate("a", SOURCE_A, dense=.9)
    b = candidate("b", SOURCE_A, dense=.8)
    c = candidate("c", SOURCE_A)
    storage = FakeStorage(dense=(a, b), lexical=(b.model_copy(update={"lexical_score": .7}), c.model_copy(update={"lexical_score": .6})))
    result = run(hybrid_search(storage, scope(), "query", object()))
    assert [item.chunk_id for item in result.candidates] == ["b", "a", "c"]
    assert result.candidates[0].fused_score == pytest.approx(1 / 61 + 1 / 62)
    assert result.candidates[1].fused_score == pytest.approx(1 / 61)
    assert result.candidates[0].dense_rank == 2 and result.candidates[0].lexical_rank == 1
    assert result.candidates[0].dense_score == .8 and result.candidates[0].lexical_score == .7
    assert set(result.stage_ms) == {"dense", "lexical"}
    assert result.degraded_reasons == ()


def test_one_channel_failure_degrades_but_both_fail_raise():
    a = candidate("a", SOURCE_A, dense=.9)
    degraded = run(hybrid_search(FakeStorage(dense=(a,), lexical=StorageUnavailable("secret")),
                                 scope(), "q", object()))
    assert [item.chunk_id for item in degraded.candidates] == ["a"]
    assert degraded.degraded_reasons == ("lexical_unavailable",)

    with pytest.raises(StorageUnavailable):
        run(hybrid_search(FakeStorage(dense=StorageUnavailable("first"),
                                      lexical=StorageUnavailable("second")), scope(), "q", object()))


def test_missing_query_embedding_skips_dense_explicitly():
    storage = FakeStorage(lexical=(candidate("a", SOURCE_A, lexical=.5),))
    result = run(hybrid_search(storage, scope(), "q", None))
    assert storage.calls == ["lexical"]
    assert result.degraded_reasons == ("dense_unavailable",)


def test_duplicate_chunk_across_channels_keeps_both_ranks():
    a = candidate("a", SOURCE_A, dense=.9, spans=(span(SOURCE_A, "block-a", 0, 5),))
    b = a.model_copy(update={"dense_score": None, "lexical_score": .4})
    result = run(hybrid_search(FakeStorage(dense=(a,), lexical=(b,)), scope(), "q", object()))
    assert len(result.candidates) == 1
    assert result.candidates[0].dense_rank == 1 and result.candidates[0].lexical_rank == 1


def test_invalid_bounds_are_rejected():
    storage = FakeStorage()
    for changes in ({"dense_k": 0}, {"limit": 0}, {"rrf_k": 0}, {"dense_k": float("inf")}):
        with pytest.raises(ValueError):
            run(hybrid_search(storage, scope(), "q", object(), **changes))


def test_evidence_pack_quotes_exact_original_spans_deterministically():
    block = SourceBlock(source=SOURCE_A, owner_id="alice", block_id="block-a",
                        raw_text="alpha beta gamma", order=0)
    first = candidate("c1", SOURCE_A, spans=(span(SOURCE_A, "block-a", 0, 5),))
    second = candidate("c2", SOURCE_A, spans=(span(SOURCE_A, "block-a", 6, 10),))
    storage = FakeStorage(blocks=(block,))
    pack = run(build_evidence_pack(
        storage, scope(), RetrievalPlan(original_query="q", intent="lookup"),
        (first, second), tokenizer=Tok(),
    ))
    assert [passage.evidence_id for passage in pack.passages] == ["E1", "E2"]
    assert [passage.quote for passage in pack.passages] == ["alpha", "beta"]
    assert all(passage.span.source == SOURCE_A for passage in pack.passages)


def test_parent_expansion_can_be_disabled_and_conflicting_blocks_are_never_faked():
    block = SourceBlock(source=SOURCE_A, owner_id="alice", block_id="block-a",
                        raw_text="alpha beta gamma", order=0)
    child = candidate("c1", SOURCE_A, spans=(span(SOURCE_A, "block-a", 0, 5),))
    parent_span = span(SOURCE_A, "block-a", 0, 16)
    from app.rag.contracts import IndexedChunk
    parent = IndexedChunk(chunk_id="p1", source=SOURCE_A, parent_id=None, kind="parent",
                          spans=(parent_span,), retrieval_text="parent", token_count=3)
    child_chunk = IndexedChunk(chunk_id="c1", source=SOURCE_A, parent_id="p1", kind="child",
                               spans=child.spans, retrieval_text="child", token_count=1)
    storage = FakeStorage(blocks=(block,), chunks=(parent, child_chunk))
    plan = RetrievalPlan(original_query="q", intent="lookup")
    expanded = run(build_evidence_pack(storage, scope(), plan, (child,), tokenizer=Tok()))
    precise = run(build_evidence_pack(storage, scope(), plan, (child,), tokenizer=Tok(),
                                      expand_parents=False))
    assert expanded.passages[0].quote == "alpha beta gamma"
    assert precise.passages[0].quote == "alpha"
    assert "Evidence is quote-verified but semantic claim support is not checked." in expanded.limitations


def test_token_budget_and_missing_blocks_are_reported_not_fabricated():
    block = SourceBlock(source=SOURCE_A, owner_id="alice", block_id="block-a",
                        raw_text="one two three four five", order=0)
    small = candidate("c1", SOURCE_A, spans=(span(SOURCE_A, "block-a", 0, 7),))
    missing = candidate("c2", SOURCE_A, spans=(span(SOURCE_A, "block-missing", 0, 3),))
    pack = run(build_evidence_pack(
        FakeStorage(blocks=(block,)), scope(), RetrievalPlan(original_query="q", intent="lookup"),
        (small, missing), tokenizer=Tok(), max_tokens=1,
    ))
    assert pack.passages == ()
    assert "passage_omitted_over_budget" in pack.limitations
    assert "missing_evidence_block" in pack.limitations


def test_source_pack_samples_evenly_and_reports_omissions():
    from app.rag.retrieval import build_source_pack
    blocks = tuple(
        SourceBlock(source=SOURCE_A, owner_id="alice", block_id=f"b{i}",
                    raw_text=f"word{i} content", order=i)
        for i in range(6)
    )
    pack = build_source_pack(
        scope(), RetrievalPlan(original_query="q", intent="source_wide"), blocks,
        tokenizer=Tok(), max_tokens=1000, max_passages=3,
    )
    assert [passage.block.block_id for passage in pack.passages] == ["b0", "b2", "b4"]
    assert [passage.evidence_id for passage in pack.passages] == ["E1", "E2", "E3"]
    assert all(passage.quote == passage.block.raw_text for passage in pack.passages)
    assert "source_pack_sampled_3_of_6" in pack.limitations

    capped = build_source_pack(
        scope(), RetrievalPlan(original_query="q", intent="source_wide"), blocks[:2],
        tokenizer=Tok(), max_tokens=3, max_passages=3,
    )
    assert [passage.block.block_id for passage in capped.passages] == ["b0"]
    assert "block_omitted_over_budget" in capped.limitations


def test_source_pack_rejects_out_of_scope_blocks():
    from app.rag.retrieval import build_source_pack
    foreign = SourceBlock(source=SOURCE_A, owner_id="bob", block_id="b1",
                          raw_text="Stolen notes", order=0)
    pack = build_source_pack(
        scope(), RetrievalPlan(original_query="q", intent="source_wide"), (foreign,),
        tokenizer=Tok(),
    )
    assert pack.passages == ()
    assert "out_of_scope_block" in pack.limitations
    assert "no_evidence_passages" in pack.limitations
