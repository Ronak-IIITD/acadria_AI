# Stage A repository audit

Inspection date: 2026-12-04. Starting checkout:
`686a491703c453e5394e71905be10cc2d921c23b`, `main`, clean working tree.
Task branch: `feat/rag-v2-stage-a-baseline`.

Both supplied Downloads documents were read in their entirety (masterplan v2,
243 lines; coding prompt, 60 lines). They describe proposed work, audited at
`b43270da14916be5f63585c5bb3e890be3cbe4e4`, not verified current behavior.
This audit covers current source code, not a live production environment.
No real environment files, uploads, conversations, or database rows were inspected.

## Current data flow and compatibility surface

| Area | Current implementation and evidence |
| --- | --- |
| Authentication | FastAPI dependencies verify Clerk JWT signatures/configured issuer and audience; session-token fallback checks allowed frontend origin. See `backend/app/middleware/auth.py:25-153`. Convex separately uses the identity subject. |
| Upload | `POST /api/upload` validates extension/signature, caps streamed bytes, extracts text, chunks and embeds synchronously within the request; processing runs in threads where appropriate. `backend/app/routes/upload.py:28-163`, `backend/app/services/document_service.py:38-68`. |
| Originals | Original bytes are saved to owner/document-hashed local paths; failed chunk persistence removes the original. Authenticated `GET /api/documents/{id}/content` requires a matching owned chunk. Listing and deletion also use owner-scoped storage. `document_service.py:32-36,58-68,134-170`, `upload.py:179-232`. This functionality already exists. |
| Parsing | TXT/MD, RTF, PDF, PPTX and DOCX are implemented. PDF page texts are joined, slides flattened; DOCX table cells are retained as flattened row strings. Empty scanned PDFs fail, but mixed pages have no per-page extraction coverage report. Chunking is 2,000 characters with 400-character overlap by default, `.strip()` per chunk. `document_service.py:78-132`, `config.py:13,60-63`. |
| Embeddings | Gemini `models/gemini-embedding-001`, 768 dimensions, separate retrieval-document/query tasks. “Batch” loops individual calls; errors yield `None`. No embedding-version metadata. `embedding_service.py:19-127`, `config.py:57`. |
| Retrieval | Active `RAGServiceImproved` fetches all owned chunks, filters selected IDs in Python, optionally filters highlight color, pools keyword and cosine scores, deduplicates by object identity, takes 3 (5 for Level Up+), and averages scores as quality. `rag_service_improved.py:106-123,294-354,445-557`. This is not RRF, calibrated answerability, or DB-side hybrid search. |
| Whole-source chat | Explicit regex intent requires selected sources, excludes highlights, shares at most 24k characters across sources, samples evenly and shortens excerpts. It **already warns** against claiming complete coverage; no section coverage ledger exists. `rag_service_improved.py:357-429`. |
| Generation | Gemini/OpenRouter use improved generation with a pre-generation low-context return. Grok/Groq use `_retrieve_context`, which drops the quality value, then call their own generation paths even with empty context. `routes/chat.py:34-141`; `grok_service.py`, `groq_service.py`, `openrouter_service.py`. Provider parity is not established. |
| History | Gemini persists user-level history, excluding it from source-wide prompts; OpenRouter persists but does not send it. Grok has separate user-level in-memory history; Groq has none. There is no notebook/thread model. `rag_service_improved.py:164-168,279-292,665-678`; `grok_service.py:34-36,109-123,262-273`. |
| Citations | Improved sources are `{title, document_id, chunk_index}` only. No claim/evidence binding, server quote check, or real PDF page anchor. The unused legacy `rag_service.py:493-496` invents page from chunk position; no backend caller/import of its factory was found. It is retained, not consolidated in Stage A. |
| Study tools | Four `/api/study/{flashcards,quiz,summary,takeaways}` endpoints select one owned document, join ordered overlapping chunks and front-truncate at 50k characters. Gemini default or explicit OpenRouter; schemas/counts are validated, evidence/answer correctness is not. `routes/study_tools.py:30-79,93-137,140-298`. |
| Storage | `rag_storage.py:97-250` uses local JSON with atomic file replacement, not multi-worker coordination. With `DATABASE_URL`, `PostgresVectorStorage` initializes tables at runtime, fetches all user vectors, and has no ANN/FTS queries/indexes or registered vector codec. No versioned migrations. PostgreSQL driver/pgvector are not in requirements. `rag_storage.py:253-508`. Actual deployment backend was **not read or inferred from secrets**. |

## Frontend integration

- `src/services/geminiService.ts:28-69` sends existing chat fields:
  `text`, `document_ids`, `use_web_search`, `model`, `level_up_mode`.
  `contextFiles=[]` sends `[]`; `undefined` omits the field. Chat-summary code
  explicitly omits selection (`:18-25`).
- Backend `schemas.py:42-73` keeps `document_ids=None` as the ordinary-query
  default corpus and `[]` as no sources. Source-wide/OpenRouter require explicit
  nonempty selection. Do not collapse these meanings.
- `src/components/Dashboard.tsx:56,132-139,173-196` auto-selects new uploads,
  restores metadata, but starts with no selection after reload; no notebook model.
- `src/services/uploadService.ts` uploads files and retrieves originals with
  bearer authentication; `src/components/PdfViewer.tsx` offers manual page
  navigation and Convex highlights. Ask-selection embeds selected text in a
  question, not a structured source span.
- `src/types.ts:23-34`, `CalmChatWindow.tsx:556-575,722-726` accept text/math/code
  blocks and legacy source strings/objects. Source badges are deduplicated,
  **non-clickable** and not claim-level citations. No citation navigation is
  added by this slice.
- `studyToolsService.ts` keeps the four single-document contracts;
  `Dashboard.tsx:449-455` uses the first selected file for toolbar generation.
- Convex owns highlight persistence (`convex/highlights.ts`, `useHighlights.ts`).
  No active backend route transfers those highlights into the RAG store.
  Offline indexed-highlight tests do not establish end-to-end highlight search.

## Risks and dependencies, prioritized

| Priority | Risk | Required evidence / next boundary |
| --- | --- | --- |
| P0 | No original page/span lineage; source lists do not prove claim support | Page-aware ingestion fixtures and exact anchor checks, then citation/claim validation |
| P0 | Grok/Groq lack the same pre-generation abstention gate | Mocked route parity and bounded failure tests before unified orchestration |
| P0 | No notebook/thread isolation; omitted selection searches owned corpus | Server-resolved scope, migration of chat-summary caller, two-notebook/history tests |
| P0 | PostgreSQL driver/codec and deployment unverified; JSON/local originals are not shared durable production storage | Disposable real Postgres integration, migration/rollback, production fail-closed configuration |
| P0 | PostgreSQL `UNIQUE(document_id,chunk_index)` and upsert omit owner/content type (`rag_storage.py:300,344-354`) | Tenant-safe uniqueness and collision tests; static risk, not a demonstrated exploit |
| P1 | Raw score pooling and “quality” mean are not calibrated; no retryable durable indexing | Fixed-span retrieval benchmark and embedding/job failure tests before changing either |
| P1 | Whole-source sampling and study-tool truncation omit content | Explicit section/topic ledgers and coverage evaluations |
| P1 | Convex accepts arbitrary document ID on highlight creation; no backend ownership attestation | Cross-store ownership design before integrating highlights, not proof of another user's highlights being exposed |
| P1 | Flashcards use a shared browser-local storage key (`Dashboard.tsx:23,104-130`) | Account-switch privacy tests and user-scoped persistence |
| P1 | Some chat error paths expose exception strings; logging may include upstream/source-derived data | Redaction and error-contract tests before production sign-off |

## Test/deployment inspection

Reviewed backend tests for auth, error handling, uploads, history, local storage,
provider parsing/OpenRouter and the mounted core workflow; frontend service,
source badge, workspace, PDF and study-tool tests. Existing core-workflow tests
already exercise selected-source/user boundaries, original retrieval,
persistence failure and all six formats; this work does not claim to introduce
those capabilities.

CI (`.github/workflows/ci.yml`) uses Python 3.12 / Node 24:

```sh
.venv/bin/python -m pytest backend/tests -q
npm test -- --run
npm exec --no -- tsc --noEmit
npm run build
```

`backend/start.sh` defaults to one worker. Requirements intentionally avoid
heavyweight ML packages. No container/platform deployment config was found.
`docs/CORE_WORKFLOW.md` already documents JSON/local-disk limitations and a
previous invalid API key; that historical note is **not** a current credential
test. Tests replace external providers/auth and cannot demonstrate live service
availability. `app.main` loads dotenv and routes instantiate default storage at
import: Stage A baseline avoids these imports altogether; regression verification
must isolate those side effects before test collection.

Actual commands/results and remaining gates: [progress.md](progress.md).
