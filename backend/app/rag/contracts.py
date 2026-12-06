"""V1 internal contracts for incremental RAG upgrades, not HTTP request models.

Scope must be resolved by authenticated data access, never accepted as proof of
authorization from a client. Offsets are zero-based, half-open Unicode character
offsets into a block's *original* raw text. PDF coordinates use unrotated, top-left
page-space points; physical page_index is zero-based, page_label is independent.
Structural citation validity does not establish semantic claim support.
"""

from enum import Enum
from datetime import datetime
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
    order: int = Field(default=0, ge=0)
    section_path: tuple[Identifier, ...] = ()
    table_rows: tuple[tuple[str, ...], ...] = ()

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
    standalone_query: str | None = Field(default=None, min_length=1, max_length=2000)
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
    page_size: tuple[float, float] | None = None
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
                    page_size=passage.block.page_size, bbox=passage.block.bbox,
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


SourceState = Literal[
    "uploaded", "extracting", "chunking", "indexing", "ready", "partial", "failed", "deleted",
]


class CoverageReport(Contract):
    """Zero-based units; text and unsupported visuals can coexist on one page."""

    unit_type: Literal["page", "slide", "document"]
    unit_count: int = Field(ge=0)
    extracted_units: tuple[int, ...] = ()
    empty_units: tuple[int, ...] = ()
    unsupported_units: tuple[int, ...] = ()
    limitations: tuple[str, ...] = ()

    @model_validator(mode="after")
    def account_for_units(self):
        groups = (self.extracted_units, self.empty_units, self.unsupported_units)
        for group in groups:
            if len(group) != len(set(group)) or any(i < 0 or i >= self.unit_count for i in group):
                raise ValueError("Coverage units must be unique and within the source")
        extracted, empty, unsupported = map(set, groups)
        if empty & (extracted | unsupported):
            raise ValueError("Empty units cannot also contain extracted/unsupported content")
        if extracted | empty | unsupported != set(range(self.unit_count)):
            raise ValueError("Coverage must account for every original unit")
        return self


class ParsedDocument(Contract):
    source: SourceRef
    owner_id: Identifier
    blocks: tuple[SourceBlock, ...]
    coverage: CoverageReport

    @model_validator(mode="after")
    def scoped_blocks(self):
        if any(b.source != self.source or b.owner_id != self.owner_id or not b.raw_text.strip()
               for b in self.blocks):
            raise ValueError("Parsed blocks must contain original text in the source's owner/version")
        if len({b.block_id for b in self.blocks}) != len(self.blocks):
            raise ValueError("Original block IDs must be unique")
        if len({b.order for b in self.blocks}) != len(self.blocks):
            raise ValueError("Original reading-order positions must be unique")
        return self


class IndexedChunk(Contract):
    chunk_id: Identifier
    source: SourceRef
    parent_id: Identifier | None = None
    kind: Literal["parent", "child"]
    spans: tuple[ChunkSpan, ...] = Field(min_length=1)
    retrieval_text: str = Field(min_length=1)
    token_count: int = Field(gt=0)

    @model_validator(mode="after")
    def chunk_lineage(self):
        if any(span.source != self.source for span in self.spans):
            raise ValueError("Chunk spans must match the immutable source version")
        if (self.kind == "parent") != (self.parent_id is None):
            raise ValueError("Children require a parent; parents cannot reference children")
        return self


class QueryEmbedding(Contract):
    model_id: Identifier
    revision: Identifier | None = None
    dimension: Literal[768] = 768
    vector: tuple[float, ...] = Field(min_length=768, max_length=768)

    @model_validator(mode="after")
    def nonzero(self):
        if not any(self.vector):
            raise ValueError("Embedding must have a nonzero norm")
        return self


class ChunkEmbedding(Contract):
    chunk_id: Identifier
    model_id: Identifier
    revision: Identifier | None = None
    dimension: Literal[768] = 768
    vector: tuple[float, ...] | None
    error_code: Identifier | None = None

    @model_validator(mode="after")
    def embedding_outcome(self):
        if self.vector is None:
            if self.error_code is None:
                raise ValueError("Missing embeddings require an explicit failure outcome")
        elif len(self.vector) != self.dimension or not any(self.vector) or self.error_code is not None:
            raise ValueError("Successful embeddings require 768 nonzero finite values and no error")
        return self


class IndexPayload(Contract):
    parsed: ParsedDocument
    chunks: tuple[IndexedChunk, ...] = Field(min_length=1)
    embeddings: tuple[ChunkEmbedding, ...]

    @model_validator(mode="after")
    def valid_index(self):
        blocks = {b.block_id: b for b in self.parsed.blocks}
        chunks = {c.chunk_id: c for c in self.chunks}
        if len(chunks) != len(self.chunks):
            raise ValueError("Chunk IDs must be unique")
        for chunk in self.chunks:
            if chunk.source != self.parsed.source:
                raise ValueError("Index chunks must use the parsed source version")
            if chunk.kind == "child":
                parent = chunks.get(chunk.parent_id)
                if parent is None or parent.kind != "parent":
                    raise ValueError("Each child must reference a parent in the same index")
                if any(not any(p.block_id == span.block_id and p.char_start <= span.char_start
                               and span.char_end <= p.char_end for p in parent.spans)
                       for span in chunk.spans):
                    raise ValueError("Child evidence must be contained in its parent's original spans")
            for span in chunk.spans:
                block = blocks.get(span.block_id)
                if block is None or span.char_end > len(block.raw_text):
                    raise ValueError("Chunk span exceeds its original block")
        children = {c.chunk_id for c in self.chunks if c.kind == "child"}
        if not children or len({e.chunk_id for e in self.embeddings}) != len(self.embeddings):
            raise ValueError("An index requires children and unique embedding outcomes")
        if {e.chunk_id for e in self.embeddings} != children:
            raise ValueError("Every child requires exactly one embedding success/failure outcome")
        if len({(e.model_id, e.revision, e.dimension) for e in self.embeddings}) > 1:
            raise ValueError("An index cannot mix embedding spaces")
        return self


class VersionMetadata(Contract):
    source: SourceRef
    filename: Identifier
    mime_type: Identifier
    byte_size: int = Field(gt=0)
    content_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    index_config_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    parser_version: Identifier
    chunker_version: Identifier
    tokenizer_id: Identifier
    embedding_model: Identifier
    embedding_revision: Identifier | None = None
    embedding_dimension: Literal[768] = 768


class JobRef(Contract):
    job_id: Identifier
    owner_id: Identifier
    notebook_id: Identifier
    source: SourceRef
    state: Literal["queued", "running", "retry", "complete", "failed", "cancelled"]
    attempt: int = Field(default=0, ge=0)


class JobLease(Contract):
    job: JobRef
    worker_id: Identifier
    token: Identifier
    expires_at: datetime
    metadata: VersionMetadata
    storage_ref: Identifier


class PublishResult(Contract):
    accepted: bool
    state: SourceState
    active_version: Identifier | None = None
    reason: Identifier | None = None


class SourceInfo(Contract):
    document_id: Identifier
    owner_id: Identifier
    notebook_id: Identifier
    state: SourceState
    active_version: Identifier | None
    desired_version: Identifier
    metadata: VersionMetadata
    storage_ref: Identifier
    created_at: datetime
    chunk_count: int = Field(default=0, ge=0)
    coverage: CoverageReport | None = None


class CleanupRef(Contract):
    owner_id: Identifier
    source: SourceRef
    storage_ref: Identifier
