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

Set `.env.local` (frontend; publishable configuration only):

```dotenv
VITE_CLERK_PUBLISHABLE_KEY=<Clerk publishable key>
VITE_CONVEX_URL=<Convex deployment URL, including local/self-hosted URLs>
VITE_BACKEND_URL=http://localhost:8000
```

Set `backend/.env` (server secrets):

```dotenv
GEMINI_API_KEY=<valid Google AI API key>
GEMINI_MODEL=gemini-3.6-flash
# Optional separate Pro model; otherwise the configured default is used.
# GEMINI_PRO_MODEL=<model accessible to this API key>
EMBEDDING_MODEL=models/gemini-embedding-001
CLERK_JWT_ISSUER=https://<your actual Clerk instance domain>
CLERK_JWT_AUDIENCE=convex
ALLOWED_ORIGINS=http://localhost:3174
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
all six parsers, source selection, user boundaries, original-file retrieval,
history, study tools, deletion, and local persistence. They do not establish
live Clerk, Convex, or AI-provider availability.

For a live smoke check: sign in, upload a short text PDF, select it, ask a question,
generate each study tool, reload and reopen the file, then delete it and confirm
it disappears after another reload. Image-only PDFs require OCR, which is not
implemented. Legacy indexes without saved originals require re-uploading to use
the document viewer.

At implementation time, Google's model lookup rejected the existing local
backend key with `API_KEY_INVALID`; replace it privately in `backend/.env` before
attempting live AI verification. Defaults use configurable model IDs rather
than the retired hardcoded Gemini 1.5/2.0 aliases. Model availability is documented
in [Google's lifecycle guide](https://aistudio.google.com/docs/deprecations).

## Test RAG chat with OpenRouter only

1. Put a fresh `OPENROUTER_API_KEY` in `backend/.env` (or a deployment secret).
   Never put it in a `VITE_*` variable, share it in chat, or commit it.
2. If you don't have a working `GEMINI_API_KEY`, leave it unset. Upload and chat
   retrieval will use keyword matching instead of Gemini embeddings.
3. Restart the backend, sign in, upload/select a text PDF, and pick an
   OpenRouter model labeled **Free** in chat. Ask a question using a term from
   the PDF, then ask one unrelated to it. The second request should not call
   the provider when there is no relevant passage.

Nemotron 3.5 Lightning and Gemma 4 31B are the supported free chat models.
Perplexity Decider v1.3 is listed but disabled: it uses the
[Decisions API](https://openrouter.ai/perplexity/pplx-decider-v1.3:free/llms.txt),
not chat completions.

Only the selected question and matching excerpts are sent to OpenRouter, not
prior chat history. OpenRouter models don't use Acadria's web search toggle.
The integration requests zero-priced routing and does not fall back to other
models. Free endpoint availability and quotas can change, and free providers
may log or retain prompts under their policies. Use non-sensitive material for
live testing and review provider data policies before a public launch.

To use OpenRouter for flashcards, quizzes, summaries, and takeaways too, set
`STUDY_OPENROUTER_MODEL=nvidia/nemotron-3.5-lightning:free` in `backend/.env`
and restart FastAPI. Leave it unset to keep Gemini as the study-tool provider.
Study tools send extracted text from the selected document to that provider,
which is more text than a chat question usually sends. Start with a small
question/card count; truncated or invalid output is reported as an error.
