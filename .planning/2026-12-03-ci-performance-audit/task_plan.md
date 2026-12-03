# Task Plan: Honest, measured CI performance

## Goal
Complete the initial CI audit and its independently reviewable PR without inventing speed/cost evidence. The overall optimization remains blocked on organization ownership and Blacksmith authorization.

## Next Step
Wait for the user's destination organization and Blacksmith spending decision before any transfer, installation, or CI implementation.

## Current Phase
Phase 5

## Phases

### Phase 1: Requirements & Discovery
- [x] Understand user intent: follow the attached CI performance instructions
- [x] Identify constraints: full merge-queue suite, no retries/skips, measured tool switches, separate PRs, no unauthorized billing
- [x] Document initial repository findings in findings.md
- **Status:** complete

### Phase 2: Planning & Structure
- [x] Select the first evidence-supported change: an audit-only report, not an unexecutable runner workflow
- [x] Record verification evidence path and external blockers
- **Status:** complete

### Phase 3: Implementation
- [x] Write docs/CI_AUDIT.md on ci/baseline-audit
- [x] Preserve unrelated runtime data and planning artifacts
- **Status:** complete

### Phase 4: Testing & Verification
- [x] Review the exact diff and execute relevant checks
- [x] Record exact commands, statuses, timings, and limitations
- **Status:** complete

### Phase 5: Delivery
- [x] Commit task files, push branch, create PR
- [x] Record observed before/after values and consolidated blockers/costs in the audit and PR; hand back the prerequisite question
- **Status:** complete

## Decisions Made
| Decision | Rationale |
|----------|-----------|
| The image is a user instruction, not a visual design reference. | Follow its actual CI requirements; no UI work is requested. |
| Audit before tool migrations or runner changes. | No checked-in workflow, ESLint, or Prettier exists; first establish real evidence. |
| Keep one orchestrator-owned plan under `.planning/2026-12-03-ci-performance-audit/`. | Existing unrelated plans and local data must not be committed. |
| Limit this PR to the requested first audit; overall optimization is blocked. | There is no application CI baseline, and mandatory merge queue is unavailable for this personal repository. No authorized Blacksmith/account setup or monthly workload exists. |
| Verification: orchestrator checks timestamp arithmetic against raw API artifacts, documentation links/commands, and scoped diff. | Docs-only change does not warrant application suites or touch runtime data; no CI performance claim is made. |

## Errors Encountered
| Error | Resolution |
|-------|------------|
| Main branch protection endpoint returns 404. | Expected repository state: main is unprotected; GraphQL also returns null protection and null queue. |
| GitHub webfetch returns llms.txt instead of requested article. | Same explorer session retrieving official article/source evidence by another supported HTTP path. |
| Explorer's initial raw reusable and Blacksmith quickstart paths returned 404. | Correct official source/Markdown paths succeeded; no conclusions based on failed responses. |
