"""Rank-fused retrieval and exact-span evidence packing.

RRF uses stored 1-based channel ranks; scores are never mixed across channels.
Evidence quotes are always slices of immutable original blocks.
"""

import asyncio
import math
import time

from pydantic import BaseModel, ConfigDict, Field

from .contracts import Candidate, ChunkSpan, EvidencePack, EvidencePassage, RetrievalPlan, Scope

_MAX_LIMITATION = "Evidence is quote-verified but semantic claim support is not checked."


class HybridResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    candidates: tuple[Candidate, ...]
    degraded_reasons: tuple[str, ...] = ()
    stage_ms: dict[str, float] = Field(default_factory=dict)


def _bounded(name, value, *, minimum=1, maximum=1000):
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValueError(f"{name} must be an integer between {minimum} and {maximum}")


async def _timed(name, awaitable, stage_ms):
    started = time.monotonic()
    try:
        return await awaitable
    finally:
        stage_ms[name] = (time.monotonic() - started) * 1000


async def hybrid_search(storage, scope: Scope, query: str, query_embedding, *,
                        dense_k=40, lexical_k=40, rrf_k=60, limit=20) -> HybridResult:
    _bounded("dense_k", dense_k)
    _bounded("lexical_k", lexical_k)
    _bounded("rrf_k", rrf_k)
    _bounded("limit", limit)
    if not query.strip():
        raise ValueError("A nonempty lexical query is required")
    stage_ms, degraded = {}, []
    # shortcut: RRF only, no cross-encoder reranker; add after a measured ablation.
    calls = [("lexical", storage.search_lexical(scope, query, lexical_k))]
    if query_embedding is None:
        degraded.append("dense_unavailable")
    else:
        calls.insert(0, ("dense", storage.search_dense(scope, query_embedding, dense_k)))
    results = await asyncio.gather(*(_timed(name, call, stage_ms) for name, call in calls),
                                   return_exceptions=True)
    channels, failures = [], []
    for (name, _), result in zip(calls, results):
        if isinstance(result, BaseException):
            failures.append(result)
            degraded.append(f"{name}_unavailable")
        else:
            channels.append((name, result))
    if not channels:
        raise failures[0]

    fused = {}
    for name, candidates in channels:
        for position, item in enumerate(candidates, 1):
            rank = getattr(item, f"{name}_rank") or position
            if type(rank) is not int or rank < 1:
                raise ValueError("Channel ranks must be positive integers")
            key = (item.source.document_id, item.source.source_version, item.chunk_id)
            row = fused.setdefault(key, {
                "candidate": item, "dense_score": None, "lexical_score": None,
                "dense_rank": None, "lexical_rank": None, "fused": 0.0,
            })
            row[f"{name}_score"] = getattr(item, f"{name}_score")
            row[f"{name}_rank"] = rank
            row["fused"] += 1 / (rrf_k + rank)

    ordered = sorted(fused.values(), key=lambda row: (
        -row["fused"], row["candidate"].source.document_id, row["candidate"].chunk_id,
    ))[:limit]
    candidates = tuple(Candidate(
        chunk_id=row["candidate"].chunk_id, source=row["candidate"].source,
        spans=row["candidate"].spans, dense_score=row["dense_score"],
        lexical_score=row["lexical_score"], fused_score=row["fused"],
        dense_rank=row["dense_rank"], lexical_rank=row["lexical_rank"],
    ) for row in ordered)
    return HybridResult(candidates=candidates, degraded_reasons=tuple(degraded), stage_ms=stage_ms)


def _merge_span(merged, incoming):
    for index, existing in enumerate(merged):
        if (existing.source == incoming.source and existing.block_id == incoming.block_id
                and incoming.char_start <= existing.char_end
                and existing.char_start <= incoming.char_end):
            merged[index] = existing.model_copy(update={
                "char_start": min(existing.char_start, incoming.char_start),
                "char_end": max(existing.char_end, incoming.char_end),
            })
            return
    merged.append(incoming)


def _tokens(tokenizer, text):
    return len(tokenizer.encode(text, disallowed_special=()))


def build_source_pack(scope: Scope, plan: RetrievalPlan, blocks, *, tokenizer,
                      max_tokens=6000, max_passages=60) -> EvidencePack:
    """Whole-source pack with explicit sampling when the source exceeds budget.

    Selection is deterministic and evenly spaced; omitted material is reported,
    never silently truncated from the front of the source.
    """
    _bounded("max_tokens", max_tokens, maximum=100000)
    _bounded("max_passages", max_passages, maximum=200)
    limitations = [_MAX_LIMITATION]
    eligible, seen = [], set()
    for block in sorted(blocks, key=lambda item: (item.source.document_id, item.order,
                                                  item.block_id)):
        if block.owner_id != scope.user_id or block.source not in scope.sources:
            limitations.append("out_of_scope_block")
            continue
        if block.block_id in seen or not block.raw_text.strip():
            continue
        seen.add(block.block_id)
        size = _tokens(tokenizer, block.raw_text)
        if size > max_tokens:
            limitations.append("block_omitted_over_budget")
            continue
        eligible.append((block, size))

    if len(eligible) > max_passages or sum(size for _, size in eligible) > max_tokens:
        limit = min(max_passages, len(eligible))
        stride = max(1, math.ceil(len(eligible) / limit))
        sampled = eligible[::stride][:limit]
        limitations.append(f"source_pack_sampled_{len(sampled)}_of_{len(eligible)}")
        eligible = sampled

    selected, used = [], 0
    for block, size in eligible:
        if used + size > max_tokens:
            limitations.append("block_omitted_over_budget")
            continue
        used += size
        selected.append((block, ChunkSpan(
            source=block.source, block_id=block.block_id,
            char_start=0, char_end=len(block.raw_text),
        )))
    if not selected:
        limitations.append("no_evidence_passages")

    return EvidencePack(
        scope=scope, plan=plan,
        passages=tuple(
            EvidencePassage(evidence_id=f"E{index}", block=block, span=span,
                            quote=block.raw_text[span.char_start:span.char_end])
            for index, (block, span) in enumerate(selected, 1)
        ),
        limitations=tuple(dict.fromkeys(limitations)),
    )


async def build_evidence_pack(storage, scope: Scope, plan: RetrievalPlan, candidates, *,
                              tokenizer, max_passages=10, max_tokens=3000,
                              expand_parents=True) -> EvidencePack:
    _bounded("max_passages", max_passages, maximum=100)
    _bounded("max_tokens", max_tokens, maximum=100000)
    candidates = tuple(candidates)
    limitations = [_MAX_LIMITATION]
    chunks = {}
    if expand_parents and candidates:
        fetched = await storage.fetch_chunks(scope, [item.chunk_id for item in candidates])
        chunks = {chunk.chunk_id: chunk for chunk in fetched}
        parent_ids = list(dict.fromkeys(
            chunk.parent_id for chunk in fetched if chunk.parent_id
        ))
        if parent_ids:
            parents = await storage.fetch_chunks(scope, parent_ids)
            chunks.update({chunk.chunk_id: chunk for chunk in parents
                           if chunk.kind == "parent"})

    ordered = []
    for item in candidates:
        parent_spans = ()
        chunk = chunks.get(item.chunk_id)
        if expand_parents and chunk is not None and chunk.parent_id:
            parent = chunks.get(chunk.parent_id)
            if parent is None:
                limitations.append("missing_parent_chunk")
            else:
                parent_spans = parent.spans
        for span in (*parent_spans, *item.spans):
            _merge_span(ordered, span)
    block_ids = list(dict.fromkeys(span.block_id for span in ordered))
    blocks = {block.block_id: block for block in await storage.fetch_blocks(scope, block_ids)}

    selected, used, missing = [], 0, False
    for span in ordered:
        if len(selected) >= max_passages:
            break
        block = blocks.get(span.block_id)
        if block is None:
            missing = True
            continue
        if block.owner_id != scope.user_id or block.source not in scope.sources:
            limitations.append("out_of_scope_block")
            continue
        if not 0 <= span.char_start < span.char_end <= len(block.raw_text):
            limitations.append("invalid_evidence_span")
            continue
        quote = block.raw_text[span.char_start:span.char_end]
        if not quote.strip():
            limitations.append("empty_evidence_span")
            continue
        size = _tokens(tokenizer, quote)
        if size > max_tokens or used + size > max_tokens:
            limitations.append("passage_omitted_over_budget")
            continue
        used += size
        selected.append((block, span, quote))
    if missing:
        limitations.append("missing_evidence_block")
    if not selected:
        limitations.append("no_evidence_passages")

    passages = tuple(
        EvidencePassage(evidence_id=f"E{index}", block=block, span=span, quote=quote)
        for index, (block, span, quote) in enumerate(selected, 1)
    )
    return EvidencePack(scope=scope, plan=plan, passages=passages,
                        limitations=tuple(dict.fromkeys(limitations)))
