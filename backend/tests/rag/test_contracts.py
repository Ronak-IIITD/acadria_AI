"""Internal V2 contracts do not change the serving API or prove claim entailment."""

import pytest
from pydantic import ValidationError

from app.models.schemas import ChatMessage, ChatResponse, ContentBlock
from app.rag.contracts import (
    AnswerStatus, Candidate, ChunkSpan, Citation, EvidencePack, EvidencePassage,
    RetrievalPlan, RetrievalTrace, Scope, SourceBlock, SourceRef,
)


def evidence_pack():
    source = SourceRef(document_id="optimization", source_version="sha256:v1")
    span = ChunkSpan(source=source, block_id="p0-b0", char_start=0, char_end=17)
    block = SourceBlock(
        source=source, owner_id="learner-a", block_id="p0-b0",
        raw_text="For f(x) = x^2/2, the gradient is x.",
        page_index=0, page_label="i", page_size=(612, 792), bbox=(10, 10, 300, 40),
    )
    return EvidencePack(
        scope=Scope(user_id="learner-a", sources=(source,)),
        plan=RetrievalPlan(original_query="What is the gradient?", intent="derive"),
        passages=(EvidencePassage(evidence_id="E1", block=block, span=span,
                                  quote=block.raw_text[:17]),),
    )


def test_empty_scope_is_explicit_and_never_means_all_sources():
    assert Scope(user_id="learner-a").sources == ()
    with pytest.raises(ValidationError):
        Scope(user_id="learner-a", sources=None)


def test_scope_rejects_multiple_versions_of_one_selected_document():
    with pytest.raises(ValidationError):
        Scope(user_id="a", sources=(
            SourceRef(document_id="d", source_version="v1"),
            SourceRef(document_id="d", source_version="v2"),
        ))


@pytest.mark.parametrize("start,end", [(-1, 1), (1, 1), (2, 1)])
def test_span_rejects_negative_empty_and_reversed_offsets(start, end):
    with pytest.raises(ValidationError):
        ChunkSpan(source=SourceRef(document_id="d", source_version="v"),
                  block_id="b", char_start=start, char_end=end)


def test_contracts_round_trip_and_keep_physical_page_separate_from_label():
    pack = evidence_pack()
    assert EvidencePack.model_validate_json(pack.model_dump_json()) == pack
    citation = pack.citation_for("E1")
    assert citation.page_index == 0
    assert citation.page_label == "i"
    assert pack.validate_citation(citation) == citation
    assert {status.value for status in AnswerStatus} == {
        "answered", "partial", "insufficient_evidence", "degraded",
    }


@pytest.mark.parametrize("change", [
    {"owner_id": "learner-b"},
    {"source": {"document_id": "foreign", "source_version": "sha256:v1"}},
    {"source": {"document_id": "optimization", "source_version": "stale"}},
])
def test_pack_rejects_foreign_owner_source_and_stale_version(change):
    data = evidence_pack().model_dump()
    data["passages"][0]["block"].update(change)
    if "source" in change:
        data["passages"][0]["span"]["source"] = change["source"]
    with pytest.raises(ValidationError):
        EvidencePack.model_validate(data)


def test_pack_rejects_evidence_outside_explicit_selection():
    data = evidence_pack().model_dump()
    data["scope"]["sources"] = ()
    with pytest.raises(ValidationError):
        EvidencePack.model_validate(data)


def test_pack_rejects_duplicate_evidence_ids():
    data = evidence_pack().model_dump()
    data["passages"] *= 2
    with pytest.raises(ValidationError):
        EvidencePack.model_validate(data)


@pytest.mark.parametrize("change", [
    {"quote": "The gradient is 42."},
    {"span": {"source": {"document_id": "optimization", "source_version": "sha256:v1"},
              "block_id": "p0-b0", "char_start": 0, "char_end": 999}},
])
def test_evidence_requires_verbatim_bounded_original_span(change):
    data = evidence_pack().model_dump()["passages"][0]
    data.update(change)
    with pytest.raises(ValidationError):
        EvidencePassage.model_validate(data)


@pytest.mark.parametrize("change", [
    {"evidence_id": "E99"}, {"quote": "A fabricated quotation."},
    {"page_index": 42}, {"page_label": "42"}, {"bbox": (1, 2, 3, 4)},
])
def test_citation_rejects_unknown_ids_quotes_and_model_invented_locations(change):
    pack = evidence_pack()
    data = pack.citation_for("E1").model_dump()
    data.update(change)
    with pytest.raises(ValueError):
        pack.validate_citation(Citation.model_validate(data))


def test_citation_lookup_rejects_unknown_evidence_id():
    with pytest.raises(ValueError, match="Unknown evidence"):
        evidence_pack().citation_for("E999")


def test_legacy_evidence_never_acquires_a_page_from_chunk_position():
    data = evidence_pack().model_dump()
    block = data["passages"][0]["block"]
    block.update(page_index=None, page_label=None, page_size=None, bbox=None,
                 extraction_method="legacy")
    citation = EvidencePack.model_validate(data).citation_for("E1")
    assert citation.page_index is None and citation.bbox is None


@pytest.mark.parametrize("change", [
    {"page_index": -1}, {"bbox": (20, 10, 10, 40)},
    {"bbox": (10, 10, 900, 40)}, {"page_size": None},
    {"page_size": (0, 792)}, {"page_size": (float("nan"), 792)},
])
def test_source_geometry_requires_a_real_bounded_page(change):
    data = evidence_pack().passages[0].block.model_dump()
    data.update(change)
    with pytest.raises(ValidationError):
        SourceBlock.model_validate(data)


def test_plan_bounds_subqueries_and_candidate_preserves_channel_scores():
    with pytest.raises(ValidationError):
        RetrievalPlan(original_query="Compare", intent="compare",
                      subqueries=("a", "b", "c", "d"))
    passage = evidence_pack().passages[0]
    candidate = Candidate(chunk_id="child-1", source=passage.block.source,
                          spans=(passage.span,), dense_score=0.8, lexical_score=17,
                          dense_rank=2, lexical_rank=1)
    assert candidate.dense_score == 0.8 and candidate.lexical_score == 17
    with pytest.raises(ValidationError):
        Candidate.model_validate({**candidate.model_dump(), "dense_score": float("nan")})


def test_candidate_cannot_reference_spans_from_another_source_version():
    passage = evidence_pack().passages[0]
    with pytest.raises(ValidationError):
        Candidate(chunk_id="child", source=SourceRef(document_id="other", source_version="v"),
                  spans=(passage.span,))


def test_trace_is_metadata_only_and_validates_durations():
    trace = RetrievalTrace(request_id="req-1", pipeline_version="legacy-keyword",
                           stage_ms={"retrieve": 0.5}, candidate_ids=("child-1",))
    assert "raw_text" not in trace.model_dump_json()
    for change in ({"query": "PRIVATE"}, {"stage_ms": {"retrieve": -1}},
                   {"stage_ms": {"retrieve": float("inf")}}):
        with pytest.raises(ValidationError):
            RetrievalTrace.model_validate({**trace.model_dump(), **change})


def test_existing_api_fields_and_selection_semantics_are_unchanged():
    assert ChatMessage(text="Explain SVM").document_ids is None
    assert ChatMessage(text="Explain SVM", document_ids=[]).document_ids == []
    assert ChatResponse(blocks=[ContentBlock(type="math", value="x^2")]).model_dump() == {
        "blocks": [{"type": "math", "value": "x^2", "language": None, "filename": None}],
        "suggestions": [], "sources": [], "status": None, "citations": [],
        "coverage": None, "limitations": [],
    }
