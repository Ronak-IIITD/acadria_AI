# Student platform implementation and verification

## 21 December 2026 · integrated workspace

The [matrix](../research/FEATURE-PARITY-MATRIX.md) tracks each workflow and its remaining scope. See [API and storage contracts](../architecture/ACADIRA-TARGET-ARCHITECTURE.md) for ownership, revision and grant rules.

| Area | Delivered and tested |
|---|---|
| Dashboard and reader | Resume, folders, pin/archive/copy, goals, exam dates, paste and table conversion, mixed upload recovery, extracted previews, PDF search and bookmarks, local speech where available. |
| Tutor | Explicit scope, V2 claim references, version checks, stop, retry, edit, copy, clear and save to note. Stopping suppresses late replies; upstream work may continue. |
| Studio | Fourteen draft formats, cited preview, saved library, note-to-source copy, dated tasks, lesson steps, slides, deck scheduling, sharing and revocation. Mind maps are expandable text and podcasts are scripts. |
| Practice | Unknown answers, missed-only retry, resumable timed self-tests, practice days and follow-up prompts. The clock and grading run on the client. Results include retries and do not measure mastery. |

Verification: 351 frontend tests across 31 files, 734 backend tests with guarded disposable PostgreSQL 16, two opt-in live-provider skips. Frontend and Convex typechecks passed. Build passed with synthetic CI variables. Isolated Chrome checked Studio note creation, reopen and share preview at 320, 390, 820 and 1440 px, and quiz retry at 390, 820 and 1440 px. Component tests checked the print payload, space backup recovery and interrupted upload queue. Browser PDF output and physical devices remain unverified.

### Reproduce with synthetic materials

1. Follow the [workflow guide](../CORE_WORKFLOW.md) with a test account. Upload the [report](../../evals/fixtures/field-study/01-north-fen.pdf), [correction](../../evals/fixtures/field-study/02-erratum.txt) and [independent trial](../../evals/fixtures/field-study/03-south-fen.txt).
2. Select the report and correction only. Ask for corrected Willow mass and percentage growth. Check for 3.20 g and 60%, then inspect the cited passages. Save the answer as a note and reopen it.
3. Create a quiz, save it, start a timed test and save before leaving. Resume with the same deadline. Submit a blank answer and check Progress for missed practice.
4. Share a synthetic note. Check the displayed text from a second test account, revoke and retry the code. Verify the other account cannot access the original.

5. Back up a space. In another browser signed into the same account, choose Restore backup. Check the goal, folder and source selection. The restored copy starts a fresh chat.
6. Select eleven small files and stop during the first batch. Check the ten unconfirmed files against the server list before sending them again. Only the unsent eleventh file should be offered for direct resume.

These are staging acceptance steps. Live Acadira sign-in, provider quality, release configuration and deployment remain unverified. Automatic space sync, durable Studio jobs, web and media ingestion, generated media, collaborative editing and additional assessment formats remain open.

## Initial investigation

**20 December 2026 · baseline `d4b59152`**

Scope: Phase 0 baseline, first authenticated Phase 1 investigation, and a bounded quiz fix. Full feature parity and deployment remain open.

| Work | Result | Evidence |
|---|---|---|
| Phase 0 | Reviewed the existing student path, configuration, tests and database boundaries. Baseline: 284 frontend and 615 backend tests passed; 21 guarded database and two live-provider checks skipped. | [Acadira audit](../architecture/ACADIRA-TARGET-ARCHITECTURE.md), [offline evaluation](../quality/AI-EVALUATION.md) |
| Phase 1 | Ran upload, study, citation, quiz and reload workflows in separate synthetic workspaces on both services. The browser profile was closed and removed; REA evidence was cleared after recording sanitized findings. | [REA ledger](../research/REA-INVESTIGATION.md), [observations and untested paths](../research/COMPETITOR-FEATURE-INVENTORY.md), [inferences and unknowns](../research/OBSERVABLE-ARCHITECTURE.md) |
| Gap analysis | Mapped 64 feature areas to priorities, source findings and acceptance criteria. A control alone does not count as successful generation. | [Parity matrix](../research/FEATURE-PARITY-MATRIX.md) |
| Quiz | Fixed first-character grading, stopped the timer on completion and reset it on retry. Added missed-only practice plus full restart. Rejected invalid choice keys, blank answers, malformed metadata and incomplete V2 sets. | [Component tests](../../src/components/__tests__/StudyToolsAccessibility.test.tsx), [API tests](../../backend/tests/test_core_workflow.py), [V2 validation](../../backend/tests/rag/test_synthesis.py) |

## Verification after changes

From the repository root with the [local prerequisites](../CORE_WORKFLOW.md):

| Check | Observed result |
|---|---|
| `npm test -- --run` | 286 passed across 30 files. New draft and timer tests failed on the baseline before the fix. |
| `npx tsc --noEmit` and the [CI Convex typecheck](../../.github/workflows/ci.yml) | Passed. No Convex changes. |
| `npm run build` | Passed with CI synthetic configuration. Local release validation rejected the Clerk publishable key and backend URL. No release configuration changed. |
| `.venv/bin/python -m pytest backend/tests -q` | 643 passed, two opt-in live-provider checks skipped with a guarded disposable PostgreSQL 16 instance. The cluster used a private Unix socket and was stopped and removed. Without the disposable database, guarded tests skip. |
| Isolated Chrome quiz component | At 390, 820 and 1440 px wide: entered `3.20 g`, missed a true/false item, finished 1/2, retried 1/1, restarted with an empty answer. No dialog overflow on restart or page errors. Synthetic questions; no live login or provider. |

Project-local read-only Toolbox inspection found ten V2 tables, six source constraints and three chunk indexes in the inspection database. Augment returned HTTP 402; local source and tests supplied the code findings. No active application data or production performance was inferred from that database.

## Initial risks and follow-up

The integrated workspace adds annotation cleanup retry and guards empty V2 chat selection. Paid exports and connected accounts were outside this pass. See the [deployment guide](../PRODUCTION.md) before release.
