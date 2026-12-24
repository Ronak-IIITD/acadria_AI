# Acadira AI Backend

FastAPI backend for Acadira AI with grounded RAG, document ingestion, study tools, and server-side free-only OpenRouter inference.

## Features

- **RESTful API** - FastAPI with automatic OpenAPI docs
- **Free-only inference** - Server-side OpenRouter gateway with live free-model verification, no paid fallback, and no local model runtime
- **Grounded RAG** - Retrieval, citations, and study-tool generation from uploaded documents
- **Document processing** - PDF, DOCX, PPTX, TXT, MD, RTF, and local OCR for images/scans
- **Auth and isolation** - Clerk JWT verification and per-owner data isolation
- **Quotas and readiness** - Per-user daily chat limits, process-local provider request limits, `/api/health`, and `/api/ready`

## Quick Start

### 1. Create virtual environment

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
```

### 2. Environment configuration

Copy `backend/.env.example` to `backend/.env` and set the required values:

```env
OPENROUTER_API_KEY=your_openrouter_key_here
CLERK_JWT_ISSUER=https://your-clerk-issuer
CLERK_JWT_AUDIENCE=convex
ALLOWED_ORIGINS=http://localhost:3174
```

OpenRouter defaults (see `backend/.env.example` for all settings):

```env
OPENROUTER_BASE_URL=https://openrouter.ai/api/v1
OPENROUTER_DEFAULT_MODEL=openrouter/free
OPENROUTER_FREE_MODELS_ONLY=true
OPENROUTER_MODEL_CACHE_TTL_SECONDS=900
OPENROUTER_MAX_REQUESTS_PER_MINUTE=20
OPENROUTER_MAX_REQUESTS_PER_DAY=50
OPENROUTER_REQUEST_TIMEOUT_SECONDS=90
OPENROUTER_MAX_OUTPUT_TOKENS=2048
AI_USER_DAILY_MESSAGE_LIMIT=5
AI_MAX_RETRIES=1
```

Keep `OPENROUTER_FREE_MODELS_ONLY=true`. Paid models, unverified models, and local models are rejected with no fallback. Model discovery and chat validation fail closed when the free catalog or eligibility cannot be verified. Never put provider keys in frontend `VITE_*` variables.

### 3. Run development server

```bash
bash backend/start.sh
```

Or from `backend/`:

```bash
.venv/bin/python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

The API is available at:

- **API**: http://localhost:8000
- **Docs**: http://localhost:8000/docs
- **Health**: http://localhost:8000/api/health
- **Readiness**: http://localhost:8000/api/ready

## API Endpoints

- **POST** `/api/chat` - Grounded chat answer from selected documents. The request includes `text`, `model`, and optional `document_ids`, style, level-up, and study-mode fields.
- **POST** `/api/chat/stream` - Server-sent events (`meta`, `delta`, `done`, `error`) over the same request contract.
- **GET** `/api/models` - Curated free chat models verified against the live OpenRouter catalog.
- **GET** `/api/models/{model_id}` - One verified curated model (IDs may contain `/`).
- **POST** `/api/upload` - Upload and index documents.
- **POST** `/api/study-tools/*` - Flashcards, quizzes, summaries, and takeaways.
- **GET** `/api/health` - Liveness check.
- **GET** `/api/ready` - Configuration, storage, and database readiness check (does not call live provider APIs).

## Project Structure

```
backend/
├── app/
│   ├── main.py                     # FastAPI app, middleware, routers
│   ├── config.py                   # Environment variables
│   ├── readiness.py                # Configuration and readiness checks
│   ├── routes/                     # API endpoints
│   │   ├── chat.py                 # /api/chat and /api/chat/stream
│   │   ├── models.py               # /api/models
│   │   ├── upload.py               # document upload
│   │   └── study_tools.py          # study-tool generation
│   ├── services/                   # Business logic
│   │   ├── openrouter_service.py   # Free-only catalog, validation, transport
│   │   ├── inference_gateway.py    # Central completion/stream gateway, retries, logs
│   │   ├── quota.py                # Provider and per-user quotas
│   │   ├── rag_service_improved.py # Grounded chat orchestration
│   │   ├── embedding_service.py    # Document embeddings
│   │   └── document_service.py     # Native text and OCR extraction
│   ├── rag/                        # Default-off RAG v2 implementation
│   ├── middleware/                 # Clerk auth and rate limiting
│   └── models/schemas.py           # Pydantic models
├── tests/                          # Backend test suite
├── requirements.txt
└── .env.example
```

## Development

### Tech stack

- **FastAPI**, **Uvicorn**, **Pydantic**
- **httpx** for server-side OpenRouter requests
- **google-generativeai** for document embeddings (not chat)
- **PyPDF2**, **PyMuPDF**, **python-docx**, **Pillow** for document processing
- **PyJWT** for Clerk token verification
- **asyncpg**, **pgvector**, **tiktoken** for optional RAG v2

### Running tests

```bash
.venv/bin/python -m pip install pytest
.venv/bin/python -m pytest backend/tests -q
```

Tests replace external AI output and authentication while exercising the mounted API paths, storage, parsing, retrieval, study tools, quotas, and SSE contracts. Live OpenRouter behavior must be checked separately with a valid key.

## Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `OPENROUTER_API_KEY` | Server-side OpenRouter API key | Yes for chat/study |
| `OPENROUTER_BASE_URL` | OpenRouter API base URL | No |
| `OPENROUTER_DEFAULT_MODEL` | Default verified free model (default `openrouter/free`) | No |
| `OPENROUTER_FREE_MODELS_ONLY` | Must remain `true` | No |
| `OPENROUTER_MODEL_CACHE_TTL_SECONDS` | Model catalog cache TTL (default `900`) | No |
| `OPENROUTER_MAX_REQUESTS_PER_MINUTE` | Process-local provider limit (default `20`) | No |
| `OPENROUTER_MAX_REQUESTS_PER_DAY` | Process-local provider limit (default `50`) | No |
| `OPENROUTER_REQUEST_TIMEOUT_SECONDS` | Provider request timeout (default `90`) | No |
| `OPENROUTER_MAX_OUTPUT_TOKENS` | Output token cap (default `2048`) | No |
| `AI_USER_DAILY_MESSAGE_LIMIT` | Per-account daily chat limit (default `5`) | No |
| `AI_MAX_RETRIES` | Transient provider retry count (default `1`) | No |
| `STUDY_OPENROUTER_MODEL` | Optional verified free study model override | No |
| `CLERK_JWT_ISSUER` | Clerk JWT issuer | Yes |
| `CLERK_JWT_AUDIENCE` | Clerk JWT audience (`convex`) | Yes |
| `ALLOWED_ORIGINS` | Comma-separated allowed frontend origins | Yes |
| `DATABASE_URL` | PostgreSQL connection for production storage | Production |
| `WHISPER_MODEL_PATH` | Optional local Whisper model path | No |
| `NARRATION_FFMPEG` | Optional local FFmpeg path | No |

Provider limits are process-local and multiply with worker count. Enforce shared limits at the edge or provider level for multi-worker deployments.

## Troubleshooting

**Import error: No module named 'app'**

Run from `backend/` or use `bash backend/start.sh`.

**OpenRouter configuration error**

Verify `OPENROUTER_API_KEY` is set and valid for `OPENROUTER_BASE_URL` without committing the key. A missing key or unverifiable free catalog returns a configuration error by design.

**CORS error**

Add the frontend origin to `ALLOWED_ORIGINS` in `backend/.env`.

## License

MIT License - See [LICENSE](../LICENSE) for details.
