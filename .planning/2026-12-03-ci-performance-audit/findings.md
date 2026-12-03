# Findings & Decisions

## Requirements
-

## Research Findings
-

## Technical Decisions
| Decision | Rationale |
|----------|-----------|

## Issues Encountered
| Issue | Resolution |
|-------|------------|

## Resources
-
# Initial findings

- Repository is nested at `/home/ronak-anand/Desktop/acadira-ai/acadria_AI`.
- Initial branch `docs/readme-and-agent-workflow` is already merged as PR #3; fetched `origin/main` is `f56576f6`.
- Unrelated user modification: `backend/data/rag_storage.json`. Do not stage/reset it.
- No `.github` workflows, ESLint configuration, or Prettier configuration were found.
- Frontend uses npm lockfile, Vite 6, Vitest 4, TypeScript 5.8, React 19. Bun 1.4.4 is installed locally.
- Existing checks: Vitest, tsc, Vite build, pytest. No lint/format script.
- Vitest defaults to file isolation; setup contains process-global mocks; disabling isolation without proving cleanup is unsafe.
- Backend requirements are pinned but pytest is not declared; backend tests use dependency stubs and synthetic storage.
- GitHub CLI authentication is available; a read-only explorer owns history/branch protection/pricing audit.
- User targets: PR median <120s, p95 <180s; wait <10s, setup <30s, lint/typecheck <5s, tests <60s/shard; measured migrations; complete merge-queue suite; fail closed.

## Audit evidence and blocking prerequisite

- Explorer completed audit; orchestrator independently inspected raw API artifacts at `/tmp/opencode/acadria-ci-audit/`.
- Requested last 150 runs: only 2 exist, both dynamic Copilot review, no application CI. Eight jobs total, all with empty step arrays.
- Waiting proxy `started_at - created_at`: nearest-rank p50 3s / p95 4s.
- Combined setup + execution `completed_at - started_at`: p50 4s / p95 257s. Cannot truthfully separate buckets.
- Repository GraphQL: `isInOrganization=false`, `isPrivate=false`, `branchProtectionRule=null`, `mergeQueue=null`. Rulesets response `[]`.
- Mandatory merge-queue protection needs an organization ownership decision; no workflow optimization can establish the invariant in current ownership state.
- No Blacksmith or GitHub settings/billing changes authorized or made. Zero registered runners alone does not prove a GitHub App is absent.
- No tool migration performed; no old/new speed evidence exists. Do not claim target achieved.
- Selected smallest first PR: durable audit report with run/job evidence, reproducible commands, unknowns, and one consolidated account/cost checklist.
- Follow-up authoritative docs: both merge queue AND Blacksmith exclude personal repositories. GitHub Free public org eligibility is documented, not empirically enabled.
- Inspected `/tmp/opencode/acadria-ci-audit/github-merge-eligibility.response:2`, `github-plans.response:67-69`, `blacksmith-quickstart-md.response:15`, and Blacksmith App documentation directly.
- Blacksmith public pricing says no card required but terms require payment method; report tells owner to verify onboarding. No standing personal token/secret is needed for provider app installation.
