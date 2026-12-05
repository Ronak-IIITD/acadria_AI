import asyncio
import json

import pytest

from app.rag.contracts import (
    AnswerStatus, ChunkSpan, CoverageReport, IndexedChunk, ParsedDocument, QueryEmbedding,
    Scope, SourceBlock, SourceInfo, SourceRef, VersionMetadata,
)
from app.rag.orchestration import answer_from_sources, build_completion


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


def test_empty_selection_abstains_without_embedding_or_provider():
    empty_scope = Scope(user_id="alice", notebook_id="nb", sources=())
    embeddings = Embeddings()
    complete, calls = complete_with([])

    result = run(answer_from_sources(
        Storage(scope=empty_scope), embeddings, Tok(), query="q", owner_id="alice",
        document_ids=[], complete=complete,
    ))
    assert result.answer.status is AnswerStatus.INSUFFICIENT_EVIDENCE
    assert result.answer.limitations == ("no_selected_sources",)
    assert embeddings.calls == [] and calls == []
    assert Storage(scope=empty_scope).calls == []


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


def test_completion_adapter_uses_injected_service_and_model():
    class Response:
        text = '{"blocks":[]}'

    class Model:
        def generate_content(self, prompt):
            return Response()

    class Gemini:
        def _get_model(self, model):
            return Model(), model

    complete = build_completion("gemini-flash", Gemini(), None, None)
    assert run(complete("prompt")) == '{"blocks":[]}'
