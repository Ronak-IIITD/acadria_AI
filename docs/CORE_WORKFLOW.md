# Core workflow: local verification and setup

The supported path is: Clerk sign-in → upload/index → select sources → chat →
flashcards, quiz, summary, or takeaways. Uploaded originals and RAG chunks remain
available after a backend restart. Originals are retrieved with authentication
when opened; the dashboard restores document metadata on reload.

## Local setup

From the repository root:

```sh
npm install
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
```

Scanned PDFs and PNG/JPG images use a local Tesseract-compatible CLI. On
Debian/Ubuntu install `tesseract-ocr` and `tesseract-ocr-eng`, or point
`ACADIRA_OCR_BIN` at the executable and optionally `ACADIRA_OCR_TESSDATA` at
its traineddata directory. No hosted OCR is called; without an engine, scanned
uploads report OCR coverage warnings or errors while native-text files still
work.

Set `.env.local` (frontend; publishable configuration only):

```dotenv
VITE_CLERK_PUBLISHABLE_KEY=<Clerk publishable key>
VITE_CONVEX_URL=<Convex deployment URL, including local/self-hosted URLs>
VITE_BACKEND_URL=http://localhost:8000
```

Set `backend/.env` (server secrets):

```dotenv
OPENROUTER_API_KEY=<valid OpenRouter API key>
CLERK_JWT_ISSUER=https://<your actual Clerk instance domain>
CLERK_JWT_AUDIENCE=convex
ALLOWED_ORIGINS=http://localhost:3174
# Optional when Tesseract is not on PATH or uses a custom traineddata directory:
# ACADIRA_OCR_BIN=/usr/bin/tesseract
# ACADIRA_OCR_TESSDATA=/usr/share/tesseract-ocr/5/tessdata
```

Configure the same `CLERK_JWT_ISSUER` in the Convex deployment environment and
create the Clerk JWT template named `convex` with audience `convex`, as described
in `CONVEX_SETUP.md`. FastAPI can accept a regular Clerk session token when
the template is unavailable, but only for a signed, unexpired session issued
for an allowed frontend origin. A token that specifies an audience must still
match the configured audience. Convex itself still needs its JWT template.
Never put an AI API key in a `VITE_*` variable.
Deploy Convex functions through your normal Convex development/deployment flow.
If `.env.development.local` points to a temporary local Convex instance,
remove that override after your cloud development deployment is ready.

Run `bash backend/start.sh` and, in a separate terminal, `npm run dev`.
Open `http://localhost:3174`.
The start script defaults to **one worker**: the local JSON store is not safe for
multiple workers or replicas. Use persistent local disk for this development
setup. Shared/object storage and a verified Postgres deployment remain separate
production-readiness work.

Optional developer-only database inspection is documented in
[Database MCP](DATABASE_MCP.md). Its isolated local database does not change this
application startup or enable PostgreSQL persistence.

## Verification

```sh
npm test -- --run
npx tsc --noEmit
# Provide release environment variables as described in PRODUCTION.md before building.
npm run build
.venv/bin/python -m pip install pytest
.venv/bin/python -m pytest backend/tests -q
```

Tests replace external
AI output and authentication, while exercising the actual mounted API paths,
native parsers, local OCR (OCR tests skip if Tesseract is unavailable), source
selection, user boundaries, original-file retrieval, history, study tools,
deletion, and local persistence. They do not establish live Clerk, Convex, or
AI-provider availability.

For a live smoke check: sign in, upload a short text PDF or the
[synthetic scanned PNG](../evals/fixtures/ocr/scan-note.png), select it, ask a
question, generate each study tool, reload and reopen the file, then delete it
and confirm it disappears after another reload. Scanned pages report OCR
coverage and open with an image viewer, extracted text preview and citation
highlight; handwriting and equations are not guaranteed. If the local OCR
engine is missing, the upload reports an unreadable/OCR warning instead of
fabricated text. Legacy indexes without saved originals require re-uploading to
use the document viewer.

## Test RAG chat with OpenRouter (free models only)

1. Put a fresh `OPENROUTER_API_KEY` in `backend/.env` (or a deployment secret).
   Never put it in a `VITE_*` variable, share it in chat, or commit it.
2. Keep `OPENROUTER_FREE_MODELS_ONLY=true`. The backend defaults are listed in
   `backend/.env.example`: `OPENROUTER_DEFAULT_MODEL=openrouter/free`, a 900-second
   model-catalog cache, 20 requests/minute, 50 requests/day, a 90-second request
   timeout per non-streaming completion including retries after model validation,
   2048 max output tokens, one retry and five chat messages per user per
   UTC day. Provider request limits are process-local; use shared enforcement for
   multi-worker deployments.
3. Retrieval uses model-assisted search and keyword matching. Other provider credentials and local Ollama are not
   supported. Missing credentials or an unverifiable free catalog fail closed with
   a configuration error.
4. Restart the backend, sign in, upload/select a text PDF, and pick a free chat
   model from the picker. The picker is populated from `GET /api/models` only
   after the server verifies each model against the live OpenRouter catalog.
5. Try “give me the gist”, then a misspelled topic and an unrelated question.
   Check that answers use only the selected document and missing evidence is
   reported separately from provider errors.

The curated selector offers Auto (`openrouter/free`), Z.ai GLM Latest, NVIDIA
Nemotron 3.5 Super VL, NVIDIA Nemotron 3.5 Lightning and Google Gemma 4 31B when
each is verified free and chat-eligible. Entries are only shown after live
verification; if the catalog or eligibility cannot be verified, the request fails
closed. `perplexity/pplx-decider*` IDs are Decisions models, not chat models, and
are rejected. Paid models and paid fallbacks are never used.

For a focused check, upload a text file containing “Photosynthesis converts sunlight
into chemical energy.” Ask “What does photosynthesis convert sunlight into? Two
words only.” Expect “Chemical energy”. Then request three practice questions
from this document and verify the count and grounding.

Default document chat asks a verified free model to choose whole-document
retrieval or suggest focused search terms. The planner sees the question, not
document text. Explicit summaries without follow-up hints skip this call. The answer call gets the
original question and selected evidence. Both calls count against the provider
quota. If retrieval finds nothing, the API returns `insufficient_evidence`;
planner failures return a provider error.

For follow-ups, set `VITE_RAG_V2_PLANNING_ENABLED=true` in `.env.local` and
`RAG_V2_PLANNING_ENABLED=true` in `backend/.env`, then restart both services.
This does not switch indexes. Up to three recent user questions from the same
signed-in conversation and source selection can go to OpenRouter for planning.
Past answers and saved transcripts are excluded. Changing accounts, spaces,
documents or source versions resets the hints.
Every provider request sets zero-priced routing, denies data collection and
disables fallbacks. Free endpoint availability and quotas can change, and free
providers may log or retain prompts under their policies. Use non-sensitive
material for live testing and review provider data policies before a public launch.

`POST /api/chat/stream` exposes server-sent events with `meta`, `delta`, `done`
and `error` events; the browser chat UI currently uses `POST /api/chat`.
If Auto is unavailable, times out or returns an invalid or incomplete summary, the default
non-streaming chat can show up to six labeled excerpts from the selected
evidence (`status: degraded`). These are source passages. Retry to request a
generated summary. Local quota and configuration errors still surface directly.

**Summary → A Document** in chat uses the selected chat model and only that
document. It counts as a chat message, skips follow-up hints and can show the
labeled Auto excerpts above. **Chat History** recaps recent exchanges on-device.

Separate study tools default to `OPENROUTER_DEFAULT_MODEL`. To use Gemma, set a verified
free ID such as `STUDY_OPENROUTER_MODEL=google/gemma-4-31b-it:free` and restart
FastAPI. Study tools send extracted text from the selected document to that
provider, which is more text than a chat question usually sends. Start with a
small question/card count; truncated or invalid output is reported as an error.

### Optional live answer checks

With OPENROUTER_API_KEY exported in the shell, run the following from the repository root.
This sends synthetic questions through the API test client to the curated free models.
It checks exact numeric answers for lookup and subtraction with a conflicting unselected file.

```bash
ACADIRA_LIVE_OPENROUTER=1 ACADIRA_LIVE_KEY="$OPENROUTER_API_KEY" \
  .venv/bin/python -m pytest backend/tests/test_core_workflow.py -k live_openrouter -q
```
