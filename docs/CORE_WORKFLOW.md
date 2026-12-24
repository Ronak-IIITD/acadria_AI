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

## Test document chat with local Ollama

Run `ollama pull qwen3.5:4b` on the API host (including when upgrading from
Qwen 2.5). If the pull returns HTTP 412, update Ollama first. Keep Ollama listening on
`127.0.0.1:11434`, set `OLLAMA_CHAT_ENABLED=true` in `backend/.env`, restart
the backend and refresh the browser. Sign in and select a document. The first
chat option is **Ollama · Qwen 3.5 4B (local)**. Chat disables thinking mode
to limit generation time. Check the picker before
sending. Local chat needs no provider key and never retries on OpenRouter.
The picker reflects configuration; a stopped Ollama service will fail at send time.
Study tools, Studio generation and the full readiness check still require OpenRouter.
Ollama uses an available NVIDIA GPU automatically. After the first question, run
`ollama ps` and confirm the `PROCESSOR` column reports `100% GPU`; if it reports
`100% CPU`, check `nvidia-smi` and the Ollama service logs. The same 16K context
fits entirely on a 6 GB GPU, and Ollama keeps the model loaded for five minutes
between questions.

Try `evals/fixtures/field-study/01-north-fen.pdf` and ask “How many hours per day
was the lamp on in the North Fen experiment?” Expect 12 hours. To exercise the
same synthetic PDF with real local inference and isolated test identities, run
`TEST_LOCAL_OLLAMA=1 .venv/bin/python -m pytest backend/tests/test_core_workflow.py -k local_pdf_answer -qs`.

## Test RAG chat with OpenRouter

1. Put a fresh `OPENROUTER_API_KEY` in `backend/.env` (or a deployment secret).
   Never put it in a `VITE_*` variable, share it in chat, or commit it.
2. Retrieval uses keywords. Other provider credentials are ignored.
3. Restart the backend, sign in, upload/select a text PDF, and pick an
   OpenRouter model labeled **Free** in chat. Ask a question using a term from
   the PDF, then ask one unrelated to it. The second request should not call
   the provider when there is no relevant passage.

Nemotron 3.5 Lightning and Gemma 4 31B are the supported free chat models.
A configured key enables the picker. Individual free endpoints can still be offline.
For a focused check, upload a text file containing “Photosynthesis converts sunlight
into chemical energy.” Ask “What does photosynthesis convert sunlight into? Two
words only.” Expect “Chemical energy”. Then request three practice questions
from this document and verify the count and grounding.

Chat sends the question and matching excerpts. For ambiguous document requests,
the default retrieval path can make an extra OpenRouter call with only the question
to decide whether to retrieve focused passages or sample the selected documents. Optional V2 follow-up planning
can also send recent questions when enabled.
The integration requests zero-priced routing and does not fall back to other
models. Free endpoint availability and quotas can change, and free providers
may log or retain prompts under their policies. Use non-sensitive material for
live testing and review provider data policies before a public launch.

Study tools default to Nemotron. To use Gemma, set
`STUDY_OPENROUTER_MODEL=google/gemma-4-31b-it:free` and restart FastAPI.
Study tools send extracted text from the selected document to that provider,
which is more text than a chat question usually sends. Start with a small
question/card count; truncated or invalid output is reported as an error.

### Optional live answer checks

With OPENROUTER_API_KEY exported in the shell, run the following from the repository root.
This sends four synthetic questions through the API test client to the two free models.
It checks exact numeric answers for lookup and subtraction with a conflicting unselected file.

```bash
ACADIRA_LIVE_OPENROUTER=1 ACADIRA_LIVE_KEY="$OPENROUTER_API_KEY" \
  .venv/bin/python -m pytest backend/tests/test_core_workflow.py -k live_openrouter -q
```
