<div align="center">
  <img src="public/favicon.svg" alt="" width="72" height="72" />
  <h1>Acadira AI</h1>
  <p><strong>From lecture material to active study.</strong></p>
  <p>Ask questions about your notes, get the big picture, and turn what you've learned into practice.</p>
  <p>
    <a href="#run-locally">Run locally</a> ·
    <a href="#how-it-works">How it works</a> ·
    <a href="#contributing">Contributing</a>
  </p>
</div>

## A study session, from start to finish

1. **Add your material.** Upload PDFs, lecture slides (`.pptx`), Word documents (`.docx`), Markdown, text, or RTF.
2. **Choose what to study.** Select the sources for your question. Ask about a specific concept, or say **“summarize the lecture”** to get an overview of the selection.
3. **Check the sources.** Answers show which documents supplied context. OpenUI formats headings, lists, tables, math, and code locally in your browser.
4. **Practice what you learned.** Generate flashcards with spaced repetition, quizzes, summaries, and key takeaways. PDF highlights sync through Convex.

## Run locally

You'll need **Node.js 22.12+ on the 22 line or Node.js 24+**, **Python 3.12**, a **Clerk** application, a **Convex** development deployment, and credentials for your chosen AI provider.

```bash
git clone https://github.com/Ronak-IIITD/acadria_AI.git
cd acadria_AI
npm ci
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
cp .env.example .env.local
cp backend/.env.example backend/.env
```

### Connect Clerk, Convex, and your model

| Where | What to configure |
| --- | --- |
| **Clerk** | Create a JWT template named `convex` with audience `convex`. |
| **`.env.local`** | Set `VITE_CLERK_PUBLISHABLE_KEY` and `VITE_CONVEX_URL`. Keep `VITE_BACKEND_URL=http://localhost:8000` for local development. |
| **`backend/.env`** | Set `CLERK_JWT_ISSUER`, `CLERK_JWT_AUDIENCE=convex`, and allow `http://localhost:3174` in `ALLOWED_ORIGINS`. Use `GEMINI_API_KEY` for the default provider or follow the [OpenRouter setup](docs/CORE_WORKFLOW.md#test-rag-chat-with-openrouter-only). |
| **Convex deployment** | Set the same `CLERK_JWT_ISSUER` as the backend, then deploy the highlight functions to that development deployment. |

Keep provider keys in `backend/.env`, never in `VITE_*` variables. The [Clerk and Convex guide](docs/CONVEX_SETUP.md) walks through the dashboards.

### Start development services

From the repository root, use separate terminals:

| Service | Command |
| --- | --- |
| Convex | `npx convex dev` |
| FastAPI | `bash backend/start.sh` |
| Vite | `npm run dev` |

Open **[localhost:3174](http://localhost:3174)**. To check that FastAPI started, open [localhost:8000/api/health](http://localhost:8000/api/health).

## How it works

```mermaid
flowchart LR
    A["Upload material"] --> B["Extract and index text"]
    B --> C["Select sources"]
    C --> D["Retrieve evidence for a question"]
    C --> E["Collect excerpts for an overview"]
    D --> F["Generate a grounded answer"]
    E --> F
    F --> G["Format with OpenUI"]
```

**React, TypeScript, and Vite** power the study workspace. **FastAPI** handles authenticated uploads, retrieval, and model requests. **Clerk** handles sign-in, **Convex** stores PDF highlights, and **OpenUI** renders answer blocks without another model call.

Focused questions use keyword and semantic retrieval when embeddings are available. Whole-source overviews draw excerpts from across the selected material instead of looking for passages that match the words “summarize the lecture.” Source badges identify the documents supplied to the model; they are not verified citations for every claim.

> **Current limits:** Image-only PDFs need OCR before upload. Keep the local JSON store on one backend worker. Hosted models receive your question and selected source text; use non-sensitive material when trying them.

## Contributing

Open an [issue](https://github.com/Ronak-IIITD/acadria_AI/issues) with the steps to reproduce a problem or the workflow you'd like to improve. Make changes on a branch and open a pull request with the checks you ran. See [AGENTS.md](AGENTS.md) for the repository workflow.

```bash
npm test -- --run
npx tsc --noEmit
npm run build
.venv/bin/python -m pip install pytest
.venv/bin/python -m pytest backend/tests -q
```

| Guide | Start here when you want to… |
| --- | --- |
| [Core workflow](docs/CORE_WORKFLOW.md) | Configure providers and verify upload, chat, and study tools end to end |
| [Study loop roadmap](docs/STUDY_LOOP_ROADMAP.md) | Understand the retrieval design and planned improvements |
| [Security](SECURITY.md) | Report a security issue |

Acadira started as a student project at IIIT Delhi, built by [Ronak Anand](https://github.com/Ronak-IIITD). It is available under the [MIT License](LICENSE).

## Deployment

Follow the [production and staging guide](docs/PRODUCTION.md) for required configuration, storage, verification and rollback.
