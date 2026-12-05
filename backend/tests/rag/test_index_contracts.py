import pytest
from pydantic import ValidationError

from app.rag.contracts import (
    ChunkEmbedding, ChunkSpan, CoverageReport, IndexPayload, IndexedChunk,
    ParsedDocument, QueryEmbedding, SourceBlock, SourceRef,
)


def payload():
    source = SourceRef(document_id="doc", source_version="v2")
    block = SourceBlock(source=source, owner_id="owner", block_id="b",
                        raw_text="A mutex provides mutual exclusion.", order=0)
    parsed = ParsedDocument(source=source, owner_id="owner", blocks=(block,),
                            coverage=CoverageReport(unit_type="page", unit_count=1,
                                                    extracted_units=(0,)))
    span = ChunkSpan(source=source, block_id="b", char_start=0, char_end=len(block.raw_text))
    parent = IndexedChunk(chunk_id="parent", source=source, kind="parent", spans=(span,),
                          retrieval_text=block.raw_text, token_count=6)
    child = IndexedChunk(chunk_id="child", source=source, kind="child", parent_id="parent",
                         spans=(span,), retrieval_text=block.raw_text, token_count=6)
    embedding = ChunkEmbedding(chunk_id="child", model_id="model", revision="r1",
                               vector=(1.0,) + (0.0,) * 767)
    return IndexPayload(parsed=parsed, chunks=(parent, child), embeddings=(embedding,))


def test_index_payload_round_trip():
    value = payload()
    assert IndexPayload.model_validate_json(value.model_dump_json()) == value


@pytest.mark.parametrize("change", [
    {"empty_units": (0,)}, {"extracted_units": (1,)},
    {"extracted_units": ()}, {"extracted_units": (0, 0)},
])
def test_coverage_accounts_for_all_units_without_hiding_empty_pages(change):
    data = dict(unit_type="page", unit_count=1, extracted_units=(0,))
    data.update(change)
    with pytest.raises(ValidationError):
        CoverageReport(**data)


def test_partial_page_can_have_native_text_and_unsupported_visual_content():
    value = CoverageReport(unit_type="page", unit_count=1, extracted_units=(0,),
                           unsupported_units=(0,), limitations=("Diagram not extracted",))
    assert value.unsupported_units == (0,)


@pytest.mark.parametrize("mutation", [
    lambda d: d["parsed"].update(owner_id="foreign"),
    lambda d: d["chunks"][1].update(parent_id="missing"),
    lambda d: d["chunks"][0].update(parent_id="child"),
    lambda d: d["chunks"][1]["spans"][0].update(char_end=999),
    lambda d: d["chunks"][0]["spans"][0].update(char_end=5),
    lambda d: d["chunks"][1].update(source={"document_id": "foreign", "source_version": "v"}),
    lambda d: d.update(embeddings=[]),
    lambda d: d["embeddings"][0].update(chunk_id="parent"),
])
def test_index_payload_rejects_invalid_lineage_and_missing_embedding_outcomes(mutation):
    data = payload().model_dump()
    mutation(data)
    with pytest.raises(ValidationError):
        IndexPayload.model_validate(data)


@pytest.mark.parametrize("vector", [(1.0,), (0.0,) * 768, (float("nan"),) * 768])
def test_embedding_space_requires_finite_nonzero_768_vectors(vector):
    with pytest.raises(ValidationError):
        QueryEmbedding(model_id="model", revision="r1", vector=vector)
    with pytest.raises(ValidationError):
        ChunkEmbedding(chunk_id="child", model_id="model", revision="r1", vector=vector)


def test_failed_embedding_is_an_explicit_outcome_not_a_ready_vector():
    failed = ChunkEmbedding(chunk_id="child", model_id="model", revision=None,
                            vector=None, error_code="provider_unavailable")
    data = payload().model_dump()
    data["embeddings"] = [failed.model_dump()]
    assert IndexPayload.model_validate(data).embeddings[0].vector is None
    with pytest.raises(ValidationError):
        ChunkEmbedding(chunk_id="child", model_id="model", vector=None)
