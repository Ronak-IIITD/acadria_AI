# Student platform investigation and quiz verification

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

## Remaining risks

Prioritize annotation deletion failure and the different source-selection defaults described in the [audit](../architecture/ACADIRA-TARGET-ARCHITECTURE.md). A live two-account Acadira journey and provider-backed answer evaluation remain unverified. Paid exports, connected accounts, permission changes and real-device accessibility were outside this pass. See the [deployment guide](../PRODUCTION.md) before release.
