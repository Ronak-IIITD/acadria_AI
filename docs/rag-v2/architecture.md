# Stage A architecture and migration contract

> **Update (B–E slice):** the V2 ingestion, storage, retrieval, grounded-answer
> and study paths now exist behind default-off flags. The Stage A description
> below records the original audit/decision state and is not rewritten; see
> “Default-off V2 implementation” at the end for the current data flow,
> rollback and known gaps.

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

## Default-off V2 implementation

The served V2 path is constructed lazily only when `RAG_V2_ENABLED=true`.
Without an explicit `RAG_V2_DATABASE_URL` it raises a typed runtime error; it
never falls back to the legacy JSON store. Chat and study have independent
flags (`RAG_V2_CHAT_ENABLED`, `RAG_V2_STUDY_ENABLED`).

```text
upload (flag on)
  → immutable private original (fsync + hash)
  → PostgreSQL source/version metadata + durable job
  → worker lease/heartbeat
  → native parser → original SourceBlocks (page/bbox/section anchors)
  → token parent/child chunks
  → bounded Gemini 768-D embeddings
  → fenced publication (stale/failed publishes cannot cut over)
  → ready | partial | failed; partial/failed replacement keeps active version

chat (both flags on)
  → authenticated owner + selected document IDs
  → resolve_scope (active versions only, notebook scoped)
  → optional bounded follow-up rewrite (planning flag only; original question retained)
  → hybrid_search: exact dense + PostgreSQL FTS in parallel
  → RRF k=60 from stored ranks, stable dedup, typed degradation
  → parent expansion + overlap dedup + token-budgeted exact-span pack
  → grounded generation with untrusted-data JSON, server E IDs
  → one bounded repair; unknown IDs drop claims; abstain if unsupported
  → ChatResponse: legacy blocks/suggestions/sources plus additive
    status/citations/coverage/limitations; source pills open the PDF page/bbox

study (both flags on)
  → active-version blocks for one authorized document
  → whole-source pack (even sampling + explicit `source_pack_sampled_*` when over budget)
    or section-window synthesis with processed/failed/omitted ledger
  → provider JSON
  → evidence-ID, duplicate and quiz-invariant validation
  → accepted artifacts only; zero accepted items fail closed
```

### Storage and isolation

PostgreSQL owns indexing transactions, leases, publication fencing and deletion
intents. Every search/fetch joins the owner, notebook, selected document IDs
and active source versions; scope is enforced inside the data-access layer.
Chunks/blocks reference immutable versions. Tombstoning deletes chunks/blocks,
cancels jobs and records cleanup refs for the immutable originals; cleanup is
acknowledged only after a durable intent exists. Filesystem originals are
finalized before enqueue, so an unknown DB commit outcome cannot justify unsafe
file deletion.

### Rollback

Set `RAG_V2_ENABLED=false` (or either feature flag false) and restart. Uploads
and chats return to the legacy path; V2 tables and originals remain untouched.
`backend/app/rag/migrations.py` refuses a nonempty rollback and verifies the
migration checksum, so destructive rollback is explicit and auditable. Reindex
any legacy source from its original before promising exact page citations; old
chunk indices are never converted into page numbers.

### Conversation-aware retrieval (separately default off)

`RAG_V2_PLANNING_ENABLED=false` keeps rewriting off even when V2 chat is
enabled. The browser also defaults `VITE_RAG_V2_PLANNING_ENABLED=false`, so
flag-off requests neither collect nor transmit question hints. When the browser
opt-in and all three backend chat/planning flags are enabled, an obvious follow-up
can use up to three recent user questions, each capped at 2,000 characters.
The browser retains these hints **only in memory** for the current authenticated
Clerk user and exact selected document-ID set. Changing user or selection,
signing out, closing/remounting the chat, or reloading drops the context.
Persisted `localStorage.chatHistory` and assistant answers are never reused.
Before transmission, the browser matches the captured active Clerk session to
the context owner, obtains a token from that same session, and rechecks the
session after token acquisition. A mismatch or missing token omits the hints.

The optional `recent_questions` request field is untrusted user input, not
server-verified conversation provenance. Authorization still comes only from
the authenticated owner and server-resolved source scope. No new conversation
data is stored, no source IDs can be supplied by the planner, and the legacy
user-global backend history is not read.

The browser flag is a Vite build-time variable: changing it requires rebuilding
the frontend. Disabling the backend planning flag stops rewrites immediately
after restart, but disabling browser hint transmission requires a build with
the browser flag false.

The planner can make one completion call with a three-second wait deadline.
It accepts only a bounded JSON standalone question and never repairs planner
output. Invalid output, timeout or provider failure falls back to the original
query with a sanitized limitation code; request cancellation propagates.
The original query is always searched. A successful rewrite can add at most
one scoped query, whose embedding and search share a three-second wait deadline;
timeout falls back to the already-retrieved original candidates. Both ranked
results are fused and deduplicated before the
existing evidence packing and citation validation. The answer prompt keeps the
original question and labels the rewrite as interpretation, not evidence.

Simple/no-history requests do not pay for a planner call. This is a narrow
follow-up heuristic, not server-owned threaded memory, semantic verification,
or a measured retrieval-quality improvement. A wait deadline cannot guarantee
that every provider SDK stops an already-running remote request.

### Deterministic comparison decomposition (separately default off)

`RAG_V2_COMPARISON_ENABLED=false` keeps decomposition off even when V2 chat is
enabled. When enabled, only explicit two-way phrasings are split
deterministically: “difference between A and B”, “compare/contrast A with B”
and “A vs B”. Each side is capped at 200 characters, and the original query is
always searched first within the unchanged server-resolved scope.

At most two supplemental embedding/search pairs run sequentially inside one
shared three-second wait deadline. Timeout or failure keeps the original
candidates and adds a sanitized limitation; successful results are rank-fused
with the original and interleaved so each side receives an early evidence-packing
slot. A side returning no candidates adds `comparison_side_uncovered`. The
decomposition is text-only, makes no planner/model call and cannot alter source
authorization. Interleaving improves exposure, not semantic coverage or
entailment; comparison answer quality remains unmeasured and human-gated.

### Known architectural gaps

- No reranker/cross-encoder adapter, HNSW index or separate BM25 comparison yet;
  exact dense search and PostgreSQL FTS are the measured baseline.
- Durable notebook/thread-scoped conversation history, multi-pass planning and
  visual/highlight routing remain incomplete.
- Local OCR uses a configured Tesseract-compatible CLI for PNG/JPEG images
  and image-only PDF pages, including unrotated citation boxes. Handwriting,
  equations, figures and complex visuals remain unsupported or unverified and
  are reported in coverage; no hosted OCR or vision model is called.
- Study artifacts expose evidence IDs in additive JSON but no dedicated
  citation UI; accepted items are structurally checked, not human-reviewed.
- Live-provider behavior, semantic support, loaded latency/cost, human labels
  and competitor comparisons remain release gates, not architectural claims.
