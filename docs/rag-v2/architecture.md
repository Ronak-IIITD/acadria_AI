# Stage A architecture and migration contract

## Decision: measure first; keep the working pipeline

Stage A adds one offline evaluation path and internal Pydantic contracts. It
does **not** replace retrieval, consolidate providers, change HTTP schemas,
reindex uploads, touch user data, or enable a V2 serving implementation.
FastAPI, React/TypeScript, existing model choices and storage interfaces remain.
No dependency is added.

```text
UNCHANGED SERVING
Clerk → upload → flattened text → fixed-character chunks → Gemini/None embeddings
      → owner-scoped JSON or PostgreSQL → Python retrieval → provider-specific generation
      → blocks + suggestions + sources → existing React consumers

NEW OFFLINE MEASUREMENT
synthetic raw sources + labeled character spans + expected claims/scope
      → actual existing chunker + in-memory scoped fixture storage
      → actual improved retrieval, embeddings explicitly unavailable
      → span/coverage metrics + saved contexts/traces + explicit missing metrics

NEW INTERNAL CONTRACTS (not wired into routes)
resolved Scope → SourceBlock/ChunkSpan → Candidate/Plan → EvidencePack
      → structural Citation validation; AnswerStatus; metadata-only RetrievalTrace
```

### Evidence contracts

`backend/app/rag/contracts.py` is the single internal contract module:

- `SourceRef` binds a document to an immutable version. `Scope` is an
  **already-authorized**, explicit source-version selection. Empty sources
  means no evidence, never all sources. Scope construction itself is not
  authentication, membership lookup, or protection against stale/deleted data.
  Those checks belong at the future data-access boundary.
- `SourceBlock` keeps raw original text and optional physical page index,
  display label, dimensions, rotation, bounding box, slide/paragraph anchor.
  Coordinates are **unrotated top-left page-space points**; physical indices
  are zero-based. Viewer rotation/viewport transformation is later work.
- `ChunkSpan` has zero-based half-open Unicode character offsets into the
  named original block, not generated retrieval text.
- `Candidate` retains separate scores/ranks, stable chunk ID and versioned spans.
  `RetrievalPlan` preserves original query, intent and at most three subqueries.
  Neither implements new ranking/planning in this slice.
- `EvidencePassage` binds server-issued `E1`-style IDs, original block and exact
  span/quote. `EvidencePack` rejects duplicate IDs, mismatched owners and
  unselected source versions. Citation resolution copies only the trusted
  location/quote; validation rejects unknown IDs or altered metadata.
- These checks prove **structural integrity**, not semantic entailment,
  mathematical correctness, actual server ownership, or model injection
  resistance. These types must never be exposed as client-authorized evidence.
  A valid ID with a false claim is still false. Production does not yet use
  these checks.
- `RetrievalTrace` allows IDs, versions, finite nonnegative stage times and
  degraded reasons, not raw query/document/history fields. It is a schema, not
  deployed telemetry. Existing application logging is unchanged.

The existing `ChatMessage`, `ContentBlock`, `ChatResponse` and frontend types
are untouched; tests assert their previous serialization and `None`/`[]`
selection semantics. No new “verified” response field is emitted.

## Verification design

Claims and owners:

| Claim | Evidence | Owner / limitation |
| --- | --- | --- |
| Measurable unchanged retrieval | CLI calls actual chunker/retrieval, fixture and code/config hashes, per-case contexts and metrics | Harness lane focused tests; parent independently runs and inspects report |
| Span labels survive chunk overlap | Hand-computed metric tests, invalid-span/quote tests; context coverage distinct from selected metadata | Harness lane; synthetic development corpus only |
| Contracts reject mismatched evidence | Negative tests for owner/version/ID/quote/geometry; round-trip tests | Parent; no semantic verifier or DB authorization claimed |
| Existing clients remain compatible | Serialization tests plus existing backend/frontend regression checks | Parent at settled state; providers/auth mocked |
| No private data or external calls in benchmark | Factory injection before constructors; no routes/dotenv/default store; disabled embeddings | Harness safety tests; no live-provider quality measured |

The cheaper alternative—keyword scoring rewritten inside an evaluator—would
not measure current retrieval. A full live end-to-end evaluation would be
stronger, but requires a human-reviewed licensed corpus and intentionally
configured disposable providers/database. It is not substituted with mock
answer-accuracy numbers.

## Versioned rollout plan (not implemented)

1. **A0 (this slice):** freeze an honest keyword-fallback development baseline,
   document gaps, establish span-based labels/contracts. Build toward the
   120-question manually grounded development set; freeze document-disjoint,
   human-written held-out sources before tuning. Do not label this seed held-out.
2. **B1 ingestion migration:** additive versioned migrations for sources,
   versions, blocks, spans and embedding metadata; owner/notebook-safe keys.
   Keep old chunks readable. Reindex saved originals into a new immutable
   parser/index version, validate extraction/anchors and only then atomically
   switch ready version. Failed/partial jobs cannot replace working indexes.
   Old files without originals require re-upload, never inferred page numbers.
3. **C1 retrieval migration:** disposable real PostgreSQL CI with extension and
   vector codec, exact dense queries and PostgreSQL FTS within scope, then
   RRF and measured ablations. FTS is not BM25; compare actual BM25 separately.
   No HNSW/reranker/graph or mandatory ML dependencies without measured value.
4. **D1 serving adoption:** only when implementation exists, introduce
   `RAG_V2_ENABLED=false` and separately default-off feature gates for
   provenance/hybrid/citation enforcement. Resolve notebook/thread/source
   authorization server-side; migrate omitted-selection callers deliberately.
   One provider-neutral evidence protocol, bounded costs/repair, validated
   citations and additive optional response fields; then clickable PDF UX.
5. **E/F:** section coverage, verified learning artifacts, selective multimodal
   processing, reliability and controlled live/competitor evaluation. Keep
   generated retrieval aids separate from authoritative original text.

**Rollback:** this Stage A slice can be removed without any schema/data/API
migration; no serving imports reference the new package. Future rollout must
retain old active-version pointers/read paths, disable the actual serving flag
on regression, cancel/tombstone jobs on deletion, and test both rollback and
concurrent source updates before enabling V2. No dormant flag is added now,
since it would falsely suggest a second implementation exists.

## Next gate

Stage B cannot promise precise citations until the original-page fixtures,
raw-span lineage, old/new compatibility and failure/retry/deletion tests pass.
Stage A is an initial development slice, not the full AcadiraBench or a
production readiness sign-off. See [audit.md](audit.md) and
[progress.md](progress.md).
