# AGENTS.md

## Required: open a pull request after every task

**After finishing every task that changes this repository, open a GitHub pull request (PR) before handing it back.** A local commit or a pushed branch alone does not complete the task.

1. Work on a task branch, not directly on `main`.
2. Review the diff, run the checks relevant to the change, and commit only the task's files.
3. Push the branch and open a PR against `main` (`gh pr create --base main`). If the task already has a PR, update it rather than opening a duplicate.
4. Include what changed, checks run, and known limitations in the PR. Return its URL. Do not merge it unless asked.

If GitHub access blocks PR creation, report the exact blocker and the branch rather than claiming the task is done. Read-only tasks have no diff and do not need an empty PR.

## Work in the right place

| Path | Responsibility |
| --- | --- |
| `src/` | React workspace, chat, study tools, and local OpenUI answer rendering |
| `backend/app/` | FastAPI, Clerk token verification, provider calls, document parsing, and retrieval |
| `backend/tests/` | API, auth, provider, and document-workflow tests |
| `convex/` | Clerk-backed PDF highlight persistence |
| `docs/` | Setup, verification, and roadmap guides |

Follow [the core workflow guide](docs/CORE_WORKFLOW.md) to configure a development environment. `npm run dev` serves the frontend on `5173`; `bash backend/start.sh` serves FastAPI on `8000`. Check for already running services before starting another copy.

## Verify and protect data

- Frontend: `npm test -- --run`, `npx tsc --noEmit`, and `npm run build` as appropriate.
- Backend: `.venv/bin/python -m pytest backend/tests -q`. Install `pytest` in the virtual environment if needed.
- Docs only: verify commands against the repo, check relative links, and run `git diff --check`.
- Use synthetic files for verification. Preserve authentication and per-user source selection; never bypass either to make a test pass.
- Never stage real `.env` files, credentials, uploads, runtime RAG storage, chat history, or local planning artifacts. Leave unrelated user changes alone.
