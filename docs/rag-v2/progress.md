# RAG v2 progress — Stage A first slice

> **Update (implementation slice B–E, default off):** canonical ingestion,
> PostgreSQL evidence storage, fenced indexing, hybrid retrieval, grounded
> answers, citation UX, coverage synthesis and evidence-backed study tools are
> implemented behind `RAG_V2_ENABLED=false` plus per-feature flags. Legacy
> routes and stored data are unchanged when flags are off. Production
> activation, live-provider benchmarks, human semantic review and a real
> licensed corpus remain **open gates**; see [release-gates.md](release-gates.md).
> The Stage A report below is retained unchanged as the historical baseline.

Status: **first Stage A slice implemented and locally verified; full Stage A
exit gate remains open.** No Stage B–F work is claimed.

The first slice is now merged as [PR #9](https://github.com/Ronak-IIITD/acadria_AI/pull/9).
See [ranked-evaluation.md](ranked-evaluation.md) for the next Stage A
measurement slice. Results below remain the historical first capture; missing
metrics are not retroactively filled into its report.

## Scope and acceptance

- Read both supplied specifications completely; audit current checkout rather
  than assuming the December masterplan snapshot.
- Preserve serving retrieval, APIs, frontend and stored user data.
- Add span-labeled synthetic development cases, a repeatable offline baseline,
  expected claims/answerability/scope labels, and internal evidence contracts.
- Report actual results, exclusions and next gates; do not turn mocked output
  into a faithfulness/correctness score.

Starting commit: `686a491703c453e5394e71905be10cc2d921c23b` on clean `main`.
Branch: `feat/rag-v2-stage-a-baseline`.

## Decisions and implementation

- [audit.md](audit.md) records inspected backend/frontend/storage/provider/test
  paths, existing fixes and remaining risks.
- [architecture.md](architecture.md) records contracts, verification ownership,
  additive versioned migration/default-off rollout and rollback plan.
- Contracts are internal and opt-in: production routes do not import them.
  *(Stage A state; superseded by the default-off B–E slice below, where the V2
  routes import them only behind flags.)*
  They validate original-span/quote/owner/version consistency, not semantic
  support or real ownership resolution.
- Evaluation measures the existing, supported **keyword fallback** with
  embeddings explicitly unavailable. It does not approximate Gemini dense
  retrieval with invented embeddings.
- Seed facts and labels are agent-authored/reviewed synthetic development
  fixtures, **not human-confirmed**, held-out, or the planned 120-course-case
  AcadiraBench. Human annotation and a larger authorized corpus remain gates.
- No serving feature flag is added for a nonexistent V2 path. The documented
  future rollout is default-off.

## Executed checks so far

| Command | Actual result |
| --- | --- |
| `.venv/bin/python -m pytest backend/tests/rag/test_contracts.py -q` (RED, before contracts existed) | Exit 2, `ModuleNotFoundError: No module named 'app.rag'`; `/tmp/opencode/rag-stage-a-contracts-red.log` |
| Same focused command after implementation (GREEN) | Exit 0, **28 passed**; `/tmp/opencode/rag-stage-a-contracts-green.log` |
| Focused mutation probe: `... pytest backend/tests/rag/test_contracts.py -q -k 'contracts_round_trip or citation_rejects'`, with citation comparison deliberately inverted | Exit 1, **5 failed, 1 passed, 22 deselected**; `/tmp/opencode/rag-stage-a-contracts-mutation.log`. Guard restored before final checks. |
| `PYTHONPATH=backend .venv/bin/python -m pytest backend/tests/rag/test_evaluation.py -q` (RED) | Exit 2, evaluator module missing; `/tmp/opencode/stage-a-evals-red.log` |
| Same harness command (initial GREEN) | Exit 0, **23 passed**; `/tmp/opencode/stage-a-evals-green.log` |
| `.venv/bin/python -m pytest backend/tests/rag/test_evaluation.py -q` after review repairs | Exit 0, **24 passed**; `/tmp/opencode/stage-a-evals-review-fixes.log` |
| `PYTHONPATH=backend .venv/bin/python -m evals.run_baseline --output evals/reports/stage-a-keyword-baseline.json` | Exit 0, **16 cases, 0 failed, 0 provider calls**; `/tmp/opencode/rag-stage-a-official-baseline.log` |
| Full backend suite via isolated wrapper below | Exit 0, **278 passed in 7.56s**, no skipped tests; `/tmp/opencode/rag-stage-a-backend-final.log` |
| `npm test -- --run` | Exit 0, **110 passed / 21 files**; `/tmp/opencode/rag-stage-a-frontend-final.log` |
| `npm exec --no -- tsc --noEmit` | Exit 0, no diagnostics; `/tmp/opencode/rag-stage-a-typecheck-final.log` |
| `npm run build` | Exit 0, built in 7.45s; `/tmp/opencode/rag-stage-a-build-final.log` |
| `git diff --cached --check` and staged scope/link/credential-pattern inspection | Exit 0; exactly 11 task files, valid relative links, no detected credential patterns or planning/runtime data; `/tmp/opencode/rag-stage-a-final-scope-check.log` |

Review repairs: remove an import-order-dependent test assumption and add a clean
subprocess isolation check; qualify the quadratic convergence guarantee for
arbitrary initialization and update the exact gold span. All writers were
reconciled and their artifacts inspected before the final checks above.
Final full-suite coverage includes **30 contract tests and 24 evaluator tests**.

Frontend output includes existing outdated browser-data notices, Zod comment
annotation/empty chunk build warnings, KaTeX quirks-mode warnings in tests and
expected error-path logging. These were not silently treated as failures or
fixed through unrelated dependency/UI changes.

Measured host: Linux x86_64, Intel Core i7-13620H, 16 logical CPUs,
Python 3.12.3. Node v26.13.0 / npm 11.20.0 are installed locally; CI uses
Node 24. Local sequential component timing must not be presented as loaded
production p95 or provider latency.

## Actual baseline — NOT a university benchmark score

Saved raw outputs, source hashes, settings, category counts and per-case traces:
[stage-a-keyword-baseline.json](../../evals/reports/stage-a-keyword-baseline.json).
This is **only the unchanged lexical fallback over pre-extracted synthetic
text**, not PDF ingestion, Gemini dense retrieval, generation or live API
quality. The capture is before any retrieval improvement, on the starting SHA
with the new task files uncommitted; the report records that dirty state
truthfully. Retrieval/chunker code and effective settings are fingerprinted.

| Measurement | Actual result / denominator |
| --- | --- |
| Cases | 16: 9 answerable targeted, 1 answerable whole-source, 6 unanswerable/scope-negative |
| Evidence label Recall@20 | **0.888889**, macro mean across 9 targeted answerable cases |
| Packed raw gold-span coverage@3 | **0.888889**, macro mean across the same 9 cases |
| Span discounted gain@10 (custom, **not nDCG**) | **0.860183**, same 9 cases |
| Whole-source labeled topic coverage | **2/3**, one case, only three authored gold checks |
| Whole-source raw gold-span coverage | **0.796610**, 94 of 118 labeled characters |
| No-context-on-unanswerable rate | **4/6**, retrieval diagnostic, **not** model abstention recall |
| Local component latency p50 / p95 / p99 | **0.058406 / 3.160660 / 4.456176 ms**, 32 sequential @3/@20 attempts, no failures |
| Provider calls / case errors | **0 / 0** |
| Conventional nDCG, dense/answer/citation/anchor quality | **null**, with explicit missing-metric reasons |

The CLI was run concurrently with local regression/build checks, not under
controlled idle-host/load conditions. Times include fixture retrieval and
context mapping, exclude source loading/chunk construction/provider work, and
are diagnostic only. No launch latency/quality target is evaluated here.
No confidence intervals or human-confirmed quality claims are made.

Important failures exposed, rather than fixed to inflate the baseline:

- The follow-up “What was that restriction?” retrieves no evidence (Recall 0);
  original-query retrieval does not rewrite using conversation history.
- The long-source sampler omits the labeled middle section, even though other
  chunks from that source are listed. Packed coverage measures actual emitted
  text, not source metadata.
- The topical SVM unanswerable case and a selected-BFS-only question about
  Dijkstra still retrieve context through keyword overlap. A relevant word
  is not sufficient evidence that the question is answerable.
- The malicious-source case measures retrieval of the mutex statement, not
  resistance of any generative model to the malicious instructions alongside it.

Parent artifact inspection verified all source/fixture hashes, all 16 result
records, zero case errors and returned-source scope; log:
`/tmp/opencode/rag-stage-a-report-inspection.log`. Snapshot identifiers:

```text
fixture SHA256: 80fb326dcaf5e564740ecf73dc7ef5459ad0a08679d4eee0f31a653474831577
retrieval/settings fingerprint: bd562532e991fd3dcb4e96a527b5e40dffbda6fb7090879dde7d5d19291fe25e
```

### Reproduce safely

From the repository root, with existing backend dependencies installed:

```sh
PYTHONPATH=backend .venv/bin/python -m evals.run_baseline \
  --output /tmp/opencode/acadira-baseline-rerun.json
.venv/bin/python -m pytest backend/tests/rag -q
```

The CLI patches factories/providers/sockets **process-globally**; run it as a
separate offline process, never embedded in a running server. It imports no
routes, dotenv or application entry point, and uses no runtime JSON/database.
Reports intentionally contain fixture text and contexts: use synthetic/
authorized non-sensitive fixtures, never commit private source/chat data.
`--dataset` accepts this initial synthetic-DEV schema only. Invalid labels,
scope leaks or failed cases return nonzero; failures invalidate aggregate
quality rather than being dropped. Preserve the checked-in snapshot and write
experiments to new report paths.

The existing full backend suite imports `app.main` during collection, which
loads dotenv and default JSON storage. The actual safe final invocation was
the following wrapper (piped to the log with `set -o pipefail`):

```sh
PYTHONPATH=backend .venv/bin/python - <<'PY'
import os
from pathlib import Path
import tempfile
from unittest.mock import patch
import pytest
from app.services.rag_storage import LocalJSONStorage

original_init = LocalJSONStorage.__init__
def no_network(*args, **kwargs):
    raise RuntimeError('External network disabled during regression tests')

with tempfile.TemporaryDirectory(prefix='rag-stage-a-tests-', dir='/tmp/opencode') as directory:
    def isolated_init(self, storage_file=None):
        original_init(self, storage_file or str(Path(directory) / 'default-rag.json'))
    with patch.dict(os.environ, {
        'GEMINI_API_KEY': '', 'GROK_API_KEY': '', 'GROQ_API_KEY': '',
        'OPENROUTER_API_KEY': '', 'DATABASE_URL': '', 'STUDY_OPENROUTER_MODEL': '',
        'CLERK_JWT_ISSUER': '', 'CLERK_JWT_AUDIENCE': '', 'CLERK_JWT_SECRET': '',
    }), patch('dotenv.load_dotenv', return_value=False), \
            patch.object(LocalJSONStorage, '__init__', isolated_init), \
            patch('socket.socket.connect', no_network):
        raise SystemExit(pytest.main(['backend/tests', '-q', '--basetemp', str(Path(directory) / 'pytest')]))
PY
```

This preserves existing fixture-specific temporary stores and mocked
providers/auth; it does not prove real JWT/provider/database behavior.

## Changed files

- `backend/app/rag/__init__.py`, `contracts.py`: internal types and structural
  evidence/citation validation; no serving imports.
- `backend/tests/rag/test_contracts.py`, `test_evaluation.py`: contracts,
  metric arithmetic, isolation, source scope, shortened context, failure tests.
- `evals/__init__.py`, `run_baseline.py`, `fixtures/academic_seed.json`:
  complete fixture → current chunker/retrieval → report slice.
- `evals/reports/stage-a-keyword-baseline.json`: actual captured baseline.
- `docs/rag-v2/audit.md`, `architecture.md`, `progress.md`: findings, decisions,
  migration/rollback, verification, limitations and next gates.

Existing routes, provider/storage/parser implementations, schemas, frontend,
dependencies, CI and deployment configuration have **no changes**.

## First-slice limitations and remaining release blockers

- Live Gemini 768-dimensional embeddings, generation, provider parity, actual
  Clerk/Convex and real PostgreSQL integration are not measured in this slice.
- Ingestion/parse coverage, provider token/cost usage, timeout rates, concurrency
  and loaded end-to-end latency are not measured by this text retrieval harness.
- Claim correctness, faithfulness, citation precision/completeness, anchor
  accuracy, answerable coverage/abstention and first validated output latency
  require live outputs plus human-calibrated labels; no values are asserted.
- Conventional nDCG@10 was unmeasured in this first capture. The
  [continuation](ranked-evaluation.md) now measures it in a separate report;
  the frozen first report keeps its original null value. Its
  overlap-deduplicated span discounted gain remains a separately named
  diagnostic, not conventional nDCG.
- Structural citation contract tests do not fix the current serving pipeline's
  lack of citation enforcement. Malicious source retrieval fixtures cannot
  establish model prompt-injection resistance.
- Exact PDFs, mathematical comprehension, tables/scans, concurrent
  ingestion/deletion and production latency/load/cost remain later gates.
- No competitor outputs were collected; no parity/superiority claim is made.
- Stage A's full exit gate remains open until the larger manually grounded
  corpus, frozen baseline outputs and critical security/contract coverage are
  reviewed. Next action: expand and human-review the authorized development
  corpus toward 120 cases, freeze document-disjoint held-out sources and
  complete the approved live baseline/missing metrics. Only then advance
  through the Stage B gate for page-aware ingestion without silently migrating
  existing indexes.

## Stage B–E implementation capture (default off)

Branch `feat/rag-v2-evidence-core`, based on merged `main`
`9fbe0b07c2ced63642b084434d611b0e52fd82e9`. This slice was authorized to
implement and test B–E with production activation still gated. All V2
construction is opt-in:

| Flag | Default | Effect |
| --- | --- | --- |
| `RAG_V2_ENABLED` | `false` | Constructs the V2 runtime/storage/worker only when true. |
| `RAG_V2_DATABASE_URL` | empty | Required explicit PostgreSQL DSN; no fallback to the legacy store. |
| `RAG_V2_ORIGINAL_ROOT` | `backend/data/rag_v2` | Private immutable original files. |
| `RAG_V2_CHAT_ENABLED` | `false` | Grounded chat path; requires `RAG_V2_ENABLED`. |
| `RAG_V2_STUDY_ENABLED` | `false` | Evidence-backed study tools; requires `RAG_V2_ENABLED`. |
| `RAG_V2_EMBEDDING_BATCH_SIZE` | `16` | Bounded Gemini embedding batch size. |
| `RAG_V2_LEASE_SECONDS` / `RAG_V2_JOB_TIMEOUT_SECONDS` / `RAG_V2_WORKER_POLL_SECONDS` | `60` / `120` / `2` | Durable worker bounds. |

With every flag off, routes construct no asyncpg pool, Gemini adapter or tiktoken
encoder and keep the previous JSON/local storage path. The legacy response
models and exact study-tool JSON are asserted unchanged.

### Implemented

- **B — canonical ingestion** (`backend/app/rag/ingestion/`, `originals.py`,
  `migrations.py`, `storage.py`, `worker.py`, `backend/migrations/001_rag_v2.sql`):
  native PDF/DOCX/PPTX/Markdown/text blocks with physical page index, displayed
  label, page size, bbox, rotation, reading order, section path, table rows and
  slide/paragraph anchors; token-based parent/child chunks (250–450 child,
  800–1500 parent, ~50 overlap where useful); content/config hashes and stable
  versions; private immutable originals finalized before enqueue; PostgreSQL
  leases, heartbeat/deadline, publication fencing, deletion intents and
  checksum-protected migration ledger.
- **C — hybrid retrieval** (`backend/app/rag/retrieval.py`): scoped exact dense
  search and PostgreSQL FTS (not labelled BM25), RRF with `k=60` from stored
  1-based ranks, stable dedup by document/version/chunk, recorded channel
  scores/ranks, parallel channels with typed degradation, parent expansion,
  overlap dedup, exact-original quotes, token-budgeted passages and explicit
  limitations. Whole-source packs sample evenly when over budget and report
  `source_pack_sampled_<kept>_of_<total>` rather than truncating the front.
- **D — grounded answers** (`generation.py`, `orchestration.py`,
  `routes/chat.py`): one provider-neutral completion contract for Gemini,
  OpenRouter, Grok and Groq; source evidence passed as JSON inside explicit
  untrusted-data delimiters; server-issued `E` IDs; model page/quote/bbox fields
  ignored; one bounded repair; unknown IDs drop the claim; abstention on empty
  or unsupported evidence; source-only mode refuses uncited factual blocks;
  optional external-knowledge mode is labelled. Chat citations now open the PDF
  at the cited page and draw the server-owned bbox region.
- **E — synthesis and study** (`synthesis.py`, `study.py`, `routes/study_tools.py`):
  section-grouped summaries with exact claim spans and an explicit
  processed/failed/omitted coverage ledger; token-window splits; stable
  limitation codes; flashcard/quiz/takeaway validation against existing server
  evidence IDs, duplicate checks, quiz option/correct-answer invariants and
  difficulty defaults. Zero accepted items fail closed instead of emitting
  unsupported material.

### Executed checks for this slice

| Command | Actual result |
| --- | --- |
| `.venv/bin/python -m pytest backend/tests/rag/test_generation.py -q` | Exit 0, **12 passed**; `/tmp/opencode/rag-v2-generation-stage-e.log` |
| `.venv/bin/python -m pytest backend/tests/rag/test_retrieval.py -q` | Exit 0, **10 passed**; `/tmp/opencode/rag-v2-retrieval-stage-e.log` |
| `.venv/bin/python -m pytest backend/tests/rag/test_synthesis.py -q` | Exit 0, **10 passed**; `/tmp/opencode/rag-v2-synthesis-stage-e.log` |
| `.venv/bin/python -m pytest backend/tests/rag/test_study.py -q` | Exit 0, **6 passed**; `/tmp/opencode/rag-v2-study-contract.log` includes the legacy study contract |
| Real PostgreSQL: `RAG_V2_TEST_DATABASE_URL=... RAG_V2_TEST_RUN_ID=... .venv/bin/python -m pytest backend/tests/rag -q` | Exit 0, **249 passed in 10.59s** including 19 real-DB tests; `/tmp/opencode/rag-v2-final-rag-db.log` |
| `.venv/bin/python -m pytest backend/tests -q` (no V2 DB env) | Exit 0, **454 passed, 19 skipped in 9.37s**; `/tmp/opencode/rag-v2-backend-all2.log` |
| Full backend with the same guarded DB env | Exit 0, **473 passed in 14.36s, 0 skipped**; `/tmp/opencode/rag-v2-final-backend-db.log` |
| `npx tsc --noEmit` | Exit 0, no diagnostics; `/tmp/opencode/rag-v2-frontend-tsc.log` |
| `npm test -- --run` | Exit 0, **111 passed / 21 files**; `/tmp/opencode/rag-v2-frontend-tests.log` |
| `npm run build` | Exit 0, built in 6.92s; `/tmp/opencode/rag-v2-frontend-build.log` |

The real-DB tests use a private socket-only PostgreSQL 16.15 with pgvector
0.6.0 and a guarded disposable database per test; they are not production
latency or scale measurements. No test in this capture called a live model,
Gemini embedding endpoint or real user document.

### Still not implemented or not verified

- No live dense embedding, generation, provider-parity, cost or latency run;
  no benchmark value from this slice is a quality claim.
- Structural citation/quote checks do not establish semantic entailment,
  mathematical correctness, human review or prompt-injection resistance of any
  live model.
- No hosted OCR/vision adapter or first-class figure/diagram extraction; local
  Tesseract OCR covers synthetic printed PNG/JPEG and scanned PDF pages only,
  see [OCR verification](../implementation/PROGRESS.md#local-ocr-for-scanned-pdfs-and-images).
- Conversation follow-up rewriting, multi-query planning loops and
  visual/highlight-specific routing remain partial (`follow_up` intent exists
  but does not rewrite the query).
- No learner-mastery persistence, spaced-repetition evidence validation or
  study-artifact UI for citation IDs beyond the additive JSON.
- No production migration applied, no deployment, no competitor outputs, no
  human-calibrated judge and no source-disjoint held-out corpus.
- PDF citation region navigation is component-tested only; no browser-level
  click-through test or manual visual review is claimed.

The next mandatory gates are listed in [release-gates.md](release-gates.md).

## Conversation-aware retrieval continuation (2026-12-06, default off)

Based on merged PR [#11](https://github.com/Ronak-IIITD/acadria_AI/pull/11)
(`3dadc8e8`), this slice adds bounded follow-up interpretation without reading
the legacy user-global chat history or changing the source authorization path.
It does **not** close the human/live/provider/production release gates.

### Behavior and privacy boundary

- The optional `recent_questions` request field accepts at most three nonblank
  strings, each at most 2,000 characters. These are untrusted user hints, not
  authenticated thread history, factual evidence, or permission to access sources.
- The browser collects only successfully completed prior user questions in
  memory, keyed to the authenticated Clerk user and exact selected-ID set.
  User/selection changes, sign-out, unmount and reload discard these hints.
  Restored localStorage entries, assistant answers and failed requests are
  excluded; the existing displayed chat history is otherwise unchanged.
- Hints are transmitted only with explicit browser opt-in and a matching,
  stable active Clerk session. Token acquisition uses that captured session's
  getter; a session change or missing token omits the hints.
- Obvious follow-ups can make one rewrite call, with a three-second wait limit,
  strict bounded JSON output and no repair. The original question is retained
  and always retrieved; a rewrite adds at most one query in the same
  server-resolved source/version scope. Ranked lists are fused and deduplicated,
  never pooled by raw similarity scores.
- Malformed output, timeout, provider error or supplemental retrieval failure
  falls back to original-query retrieval with sanitized limitation codes.
  Supplemental embedding and search share a separate three-second wait limit,
  so a stalled optional query cannot indefinitely block existing evidence.
  Cancellation propagates. The answer prompt labels the rewrite as untrusted
  interpretation and still requires server-owned evidence citations.
- Empty evidence preserves degradation limitations, and a provider returning
  `blocks=[]` now reports `insufficient_evidence`, not `answered`.

### Corrected provider-routing claim

The earlier B–E capture described a shared OpenRouter path, but its HTTP route
still returned through legacy generation **before** checking V2 flags.
This continuation reproduces and removes that bypass: supported OpenRouter
models now use the same V2 grounding and source-only web-search restriction
when V2 chat is enabled. Their flag-off legacy behavior remains unchanged.
This is deterministic route coverage, not live-provider parity certification.

### Flags and rollback

| Flag | Default | Effect |
| --- | --- | --- |
| `RAG_V2_PLANNING_ENABLED` | `false` | Allows V2 chat to consume recent-question hints; requires both existing V2/chat flags. |
| `VITE_RAG_V2_PLANNING_ENABLED` | `false` / unset | Browser collection/transmission opt-in; only the literal `true` enables it. |

Keep both flags off until the follow-up privacy and live-quality gates pass.
Changing the backend flag requires restart; changing the Vite flag requires a
frontend rebuild. Disable both to stop rewriting **and** browser hint transmission.
No migration, dependency, existing synthetic fixture or frozen baseline report
changes are needed.

### Remaining limitations

The routing heuristic intentionally handles only obvious contextual questions.
User-question-only context cannot recover facts that appeared solely in an
assistant's prior answer. Hints are session-local, not durable notebook/thread
memory; the existing global displayed chat-history privacy issue is not fixed
by this slice. A hostile client can fabricate question hints, but cannot change
the server-resolved source scope through them.

No live rewrite/embedding/generation quality, provider latency/cost, browser
click-through, human semantic-support review or production activation is
claimed. The three-second limits bound planner/supplemental waiting; provider SDK cancellation
may not terminate an already-running remote request. See
[architecture.md](architecture.md#conversation-aware-retrieval-separately-default-off)
and [release-gates.md](release-gates.md) for the boundary and release requirements.

### Executed checks

| Command / evidence path | Actual result |
| --- | --- |
| `.venv/bin/python -m pytest backend/tests/rag/test_planning.py backend/tests/rag/test_orchestration.py backend/tests/rag/test_generation.py -q` | Exit 0, **57 passed**; `/tmp/opencode/conversation-planning/supplemental-deadline-green.log` |
| `.venv/bin/python -m pytest backend/tests/rag/test_chat_v2.py -q` | Exit 0, **22 passed**; `/tmp/opencode/rag-v2-follow-up-routes-green.log` |
| `npx vitest run src/services/__tests__/geminiService.test.ts src/components/__tests__/CalmChatWindow.test.tsx` | Exit 0, **48 passed**; `/tmp/opencode/followup-frontend-session-green.log` |
| Isolated full backend invocation below | Exit 0, **513 passed, 19 skipped**, 4 existing FastAPI deprecation warnings; `/tmp/opencode/rag-v2-follow-up-backend-final-primed.log` |
| `npm test -- --run` | Exit 0, **145 passed / 21 files**; `/tmp/opencode/rag-v2-follow-up-frontend-final.log` |
| `npx tsc --noEmit` | Exit 0, no diagnostics; `/tmp/opencode/rag-v2-follow-up-typecheck-final.log` |
| `npm run build` | Exit 0, built in 6.96s; `/tmp/opencode/rag-v2-follow-up-build-final.log` |

The 19 skips are the guarded PostgreSQL/runtime tests: no disposable database
was present in this runtime. The SQL, storage, worker and migration code are
unchanged, but prior real-DB results are not a fresh pass for this run.
Independent review caught and repaired the session-switch privacy race,
flag-off hint transmission, and unbounded supplemental retrieval. Real-hang
tests cover the supplemental deadline. A planning-flag inversion mutation
correctly failed the disabled-planner test before restoring the condition.

The first isolated backend run had 38 tokenizer-fixture setup errors because
the public `cl100k_base` asset was not cached and the network guard blocked its
download. Prewarming only that static asset fixed setup; no implementation or
test was weakened. The 1,681,126-byte asset matched tiktoken's expected SHA256
`223921b76ee99bde995b7ff738513eef100fb51d18c93597a113bcffe865b2a7`.

To reproduce the guarded full run from the repository root:

```sh
export TIKTOKEN_CACHE_DIR=/tmp/opencode/acadira-follow-up-tokenizer
.venv/bin/python -c 'import tiktoken; tiktoken.get_encoding("cl100k_base")'
PYTHONPATH=backend .venv/bin/python - <<'PY'
import os
from pathlib import Path
import tempfile
from unittest.mock import patch
import pytest

isolated = {
    'GEMINI_API_KEY': '', 'GOOGLE_API_KEY': '', 'GROK_API_KEY': '', 'GROQ_API_KEY': '',
    'OPENROUTER_API_KEY': '', 'DATABASE_URL': '', 'STUDY_OPENROUTER_MODEL': '',
    'CLERK_JWT_ISSUER': '', 'CLERK_JWT_AUDIENCE': '', 'CLERK_JWT_SECRET': '',
    'RAG_V2_ENABLED': 'false', 'RAG_V2_CHAT_ENABLED': 'false',
    'RAG_V2_STUDY_ENABLED': 'false', 'RAG_V2_PLANNING_ENABLED': 'false',
    'RAG_V2_DATABASE_URL': '', 'RAG_V2_TEST_DATABASE_URL': '', 'RAG_V2_TEST_RUN_ID': '',
}
def no_network(*args, **kwargs):
    raise RuntimeError('External network disabled during regression tests')

with patch.dict(os.environ, isolated), patch('dotenv.load_dotenv', return_value=False):
    from app.services.rag_storage import LocalJSONStorage
    original_init = LocalJSONStorage.__init__
    with tempfile.TemporaryDirectory(prefix='rag-v2-follow-up-tests-', dir='/tmp/opencode') as directory:
        def isolated_init(self, storage_file=None):
            original_init(self, storage_file or str(Path(directory) / 'default-rag.json'))
        with patch.object(LocalJSONStorage, '__init__', isolated_init), patch('socket.socket.connect', no_network):
            raise SystemExit(pytest.main([
                'backend/tests', '-q', '-rs', '--basetemp', str(Path(directory) / 'pytest'),
            ]))
PY
```

The preflight may download public tokenizer data; the actual suite blocks
external sockets, disables dotenv/provider credentials and redirects default
JSON storage to a temporary directory. It does not exercise live services,
production data, or a real database.

## Comparison decomposition continuation (2026-12-06, default off)

Based on merged PR [#12](https://github.com/Ronak-IIITD/acadria_AI/pull/12)
(`1d6346bd`), this slice adds deterministic two-way comparison retrieval. It
does not touch schema, storage, dependencies, legacy routes, frozen fixtures or
baseline reports, and does not close live/human/production gates.

### Behavior and boundary

- `RAG_V2_COMPARISON_ENABLED=false`; it requires `RAG_V2_ENABLED` and
  `RAG_V2_CHAT_ENABLED`. Disabling the flag and restarting restores the previous
  single-query path immediately.
- Only explicit “difference between A and B”, “compare/contrast A with B” and
  “A vs B” forms split; at most two sides, each 1–200 characters. The original
  query is always embedded and searched first within the unchanged scope.
- Supplemental embedding/search uses the same server-resolved scope and the
  existing shared three-second wait deadline. Timeout or failure keeps original
  candidates with `comparison_retrieval_timeout` or
  `comparison_retrieval_unavailable`; a side returning no candidates adds
  `comparison_side_uncovered`.
- Successful ranking is RRF-fused with the original and interleaved so each side
  receives an early evidence-packing slot. This improves exposure only; it is
  not a semantic-coverage or balance guarantee.
- The path makes no planner/model call and adds no text to the answer prompt.
  A client cannot change source IDs, owner or authorization through the
  decomposed strings.

### Executed checks

| Command / evidence path | Actual result |
| --- | --- |
| `.venv/bin/python -m pytest backend/tests/rag/test_planning.py backend/tests/rag/test_orchestration.py backend/tests/rag/test_chat_v2.py -q` | Exit 0, **84 passed**; `/tmp/opencode/comparison-decomposition-green2.log` |
| Isolated full backend invocation (same guard as the previous slice plus `RAG_V2_COMPARISON_ENABLED=false`) | Exit 0, **532 passed, 19 skipped**, 4 existing FastAPI deprecation warnings; `/tmp/opencode/rag-v2-comparison-backend-final2.log` |
| RED before implementation | Collection error because `comparison_subqueries` was absent, which also blocked the other two modules in that run; `/tmp/opencode/comparison-decomposition-red.log` |

Independent read-only review caught multi-way comparisons being split as
two-sided; the parser now rejects additional `vs`/`versus` delimiters. Tests also
cover the shared deadline on the second side, retrieval/embedding failures,
cancellation propagation and retention of original-only candidates. Mutating
the default to enabled correctly failed the flag-off regression before it was
restored.

The 19 skips remain the guarded PostgreSQL/runtime tests; no disposable database
was present. The full suite retains the blocked-socket, blank-credential and
temporary-storage guard described above, with the tokenizer asset prewarmed.
No frontend file changed in this slice.

### Remaining limitations

The split is intentionally narrow: three phrasings, two sides, English word
order, no pronoun resolution and no multi-hop chain. Round-robin ordering does
not prove both sides are answerable or semantically entailed, and the token
budget can still omit part of one side. No live comparison benchmark,
decomposition-quality labeling, latency/cost measurement or human review was
run. Existing single-query fallback still applies when the flag is off.
