"""V1 internal contracts for incremental RAG upgrades, not HTTP request models.

Scope must be resolved by authenticated data access, never accepted as proof of
authorization from a client. Offsets are zero-based, half-open Unicode character
offsets into a block's *original* raw text. PDF coordinates use unrotated, top-left
page-space points; physical page_index is zero-based, page_label is independent.
Structural citation validity does not establish semantic claim support.
"""

from enum import Enum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Identifier = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
NonnegativeFloat = Annotated[float, Field(ge=0, allow_inf_nan=False)]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False)


class SourceRef(Contract):
    document_id: Identifier
    source_version: Identifier


class Scope(Contract):
    """Resolved explicit selection. Empty sources means no evidence, never all."""

    user_id: Identifier
    notebook_id: Identifier | None = None
    thread_id: Identifier | None = None
    sources: tuple[SourceRef, ...] = ()

    @model_validator(mode="after")
    def unique_sources(self):
        ids = [source.document_id for source in self.sources]
        if len(ids) != len(set(ids)):
            raise ValueError("Select one version per document")
        return self


class ChunkSpan(Contract):
    source: SourceRef
    block_id: Identifier
    char_start: int = Field(ge=0)
    char_end: int = Field(gt=0)

    @model_validator(mode="after")
    def ordered_offsets(self):
        if self.char_end <= self.char_start:
            raise ValueError("A source span must be nonempty and ordered")
        return self


class SourceBlock(Contract):
    source: SourceRef
    owner_id: Identifier
    block_id: Identifier
    raw_text: str = Field(min_length=1)
    content_type: Literal["text", "heading", "equation", "table", "caption", "highlight"] = "text"
    extraction_method: Literal["native", "ocr", "manual", "legacy"] = "native"
    page_index: int | None = Field(default=None, ge=0)
    page_label: Identifier | None = None
    page_size: tuple[float, float] | None = None
    rotation: Literal[0, 90, 180, 270] = 0
    bbox: tuple[float, float, float, float] | None = None
    slide_number: int | None = Field(default=None, ge=1)
    paragraph_anchor: Identifier | None = None

    @model_validator(mode="after")
    def valid_geometry(self):
        if self.page_index is None and (
            self.page_label is not None or self.page_size is not None or self.bbox is not None
        ):
            raise ValueError("PDF geometry/labels require a physical page")
        if self.page_size is not None and any(size <= 0 for size in self.page_size):
            raise ValueError("Page dimensions must be positive")
        if self.bbox is not None:
            if self.page_size is None:
                raise ValueError("Bounding boxes require page dimensions")
            x0, y0, x1, y1 = self.bbox
            width, height = self.page_size
            if not (0 <= x0 < x1 <= width and 0 <= y0 < y1 <= height):
                raise ValueError("Bounding box must lie within its unrotated page")
        return self


class RetrievalPlan(Contract):
    original_query: str = Field(min_length=1)
    intent: Literal[
        "lookup", "explain", "derive", "compare", "follow_up", "source_wide", "highlight", "visual",
    ]
    subqueries: tuple[Identifier, ...] = Field(default=(), max_length=3)


class Candidate(Contract):
    chunk_id: Identifier
    source: SourceRef
    spans: tuple[ChunkSpan, ...] = Field(min_length=1)
    dense_score: float | None = None
    lexical_score: float | None = None
    fused_score: float | None = None
    dense_rank: int | None = Field(default=None, ge=1)
    lexical_rank: int | None = Field(default=None, ge=1)

    @model_validator(mode="after")
    def same_source(self):
        if any(span.source != self.source for span in self.spans):
            raise ValueError("Candidate spans must reference its source version")
        return self


class EvidencePassage(Contract):
    evidence_id: str = Field(pattern=r"^E[1-9][0-9]*$")
    block: SourceBlock
    span: ChunkSpan
    quote: str = Field(min_length=1)

    @model_validator(mode="after")
    def exact_original_span(self):
        if self.span.source != self.block.source or self.span.block_id != self.block.block_id:
            raise ValueError("Evidence span must reference its original block")
        if self.span.char_end > len(self.block.raw_text):
            raise ValueError("Evidence span exceeds original text")
        if self.quote != self.block.raw_text[self.span.char_start:self.span.char_end]:
            raise ValueError("Evidence quote must equal the original source span")
        return self


class Citation(Contract):
    evidence_id: str = Field(pattern=r"^E[1-9][0-9]*$")
    span: ChunkSpan
    quote: str = Field(min_length=1)
    page_index: int | None = Field(default=None, ge=0)
    page_label: Identifier | None = None
    bbox: tuple[float, float, float, float] | None = None


class EvidencePack(Contract):
    scope: Scope
    plan: RetrievalPlan
    passages: tuple[EvidencePassage, ...] = ()
    limitations: tuple[str, ...] = ()

    @model_validator(mode="after")
    def scoped_unique_evidence(self):
        ids = [passage.evidence_id for passage in self.passages]
        if len(ids) != len(set(ids)):
            raise ValueError("Evidence IDs must be unique within a pack")
        for passage in self.passages:
            if passage.block.owner_id != self.scope.user_id:
                raise ValueError("Evidence owner is outside resolved scope")
            if passage.block.source not in self.scope.sources:
                raise ValueError("Evidence source version is outside resolved scope")
        return self

    def citation_for(self, evidence_id: str) -> Citation:
        """Resolve metadata from server-owned evidence, not model-authored anchors."""
        for passage in self.passages:
            if passage.evidence_id == evidence_id:
                return Citation(
                    evidence_id=evidence_id, span=passage.span, quote=passage.quote,
                    page_index=passage.block.page_index, page_label=passage.block.page_label,
                    bbox=passage.block.bbox,
                )
        raise ValueError("Unknown evidence ID")

    def validate_citation(self, citation: Citation) -> Citation:
        """Check identity/location/quote only; semantic support needs a separate gate."""
        if citation != self.citation_for(citation.evidence_id):
            raise ValueError("Citation differs from original server-resolved evidence")
        return citation


class AnswerStatus(str, Enum):
    ANSWERED = "answered"
    PARTIAL = "partial"
    INSUFFICIENT_EVIDENCE = "insufficient_evidence"
    DEGRADED = "degraded"


class RetrievalTrace(Contract):
    """Metadata only: never include raw queries, source text or chat history."""

    request_id: Identifier
    pipeline_version: Identifier
    source_versions: tuple[SourceRef, ...] = ()
    candidate_ids: tuple[Identifier, ...] = ()
    stage_ms: dict[Identifier, NonnegativeFloat] = Field(default_factory=dict)
    degraded_reasons: tuple[str, ...] = ()
