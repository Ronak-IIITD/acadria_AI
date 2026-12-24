import os
from contextlib import asynccontextmanager
from pathlib import Path
from dotenv import load_dotenv

# ⚠️ CRITICAL: Load environment variables FIRST, before any other imports!
# This ensures API keys are available when services initialize
env_path = Path(__file__).parent.parent / ".env"
load_dotenv(dotenv_path=env_path)
# Now import the rest after env vars are loaded
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from app.config import ALLOWED_ORIGINS
from app.routes import chat, upload, models, study_tools, library, studio, transcription, narration
from app.middleware.rate_limit import RateLimitMiddleware
from app.readiness import check_storage, configuration_errors, validate_index_configuration
from app.services.rag_storage import get_rag_storage_instance
from fastapi.responses import JSONResponse
import uvicorn


@asynccontextmanager
async def lifespan(app: FastAPI):
    from app.rag.runtime import get_runtime
    validate_index_configuration()
    if os.getenv("ACADIRA_ENV") == "production":
        errors = configuration_errors()
        if errors:
            raise RuntimeError("Incomplete production configuration for " + ", ".join(errors))
        await check_storage()
    runtime = get_runtime()
    if runtime is not None:
        runtime.start_background()
    try:
        yield
    finally:
        if runtime is not None:
            await runtime.close()
        else:
            storage = get_rag_storage_instance()
            if hasattr(storage, "close"):
                await storage.close()


app = FastAPI(
    lifespan=lifespan,
    title="Acadira AI API",
    description="Backend API for Acadira AI with RAG capabilities",
    version="1.0.0",
)

# Add request ID middleware (for distributed tracing)
from app.middleware.request_id import RequestIDMiddleware

# Add request ID middleware
app.add_middleware(RequestIDMiddleware)

# Add rate limiting middleware (before CORS)
app.add_middleware(RateLimitMiddleware)



@app.middleware('http')
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    # Content Security Policy
    response.headers['Content-Security-Policy'] = "default-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'"
    # X-Content-Type-Options
    response.headers['X-Content-Type-Options'] = 'nosniff'
    # X-Frame-Options
    response.headers['X-Frame-Options'] = 'DENY'
    # Referrer-Policy
    response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    # Strict-Transport-Security (for HTTPS)
    response.headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains'
    return response

# CORS configuration - Allow production origins via environment variable
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
    expose_headers=["X-Section-Ends"],
)

# Include routers
app.include_router(chat.router, prefix="/api", tags=["chat"])
app.include_router(upload.router, prefix="/api", tags=["upload"])
app.include_router(transcription.router, prefix="/api", tags=["upload"])
app.include_router(models.router, prefix="/api", tags=["models"])
app.include_router(study_tools.router, prefix="/api", tags=["study-tools"])
app.include_router(library.router, prefix="/api", tags=["library"])
app.include_router(studio.router, prefix="/api", tags=["studio"])
app.include_router(narration.router, prefix="/api", tags=["studio"])


@app.get("/")
async def root():
    return {
        "message": "Welcome to Acadira AI API",
        "version": "1.0.0",
        "docs": "/docs",
    }


@app.get("/api/health")
async def health_check():
    return {"status": "alive", "version": "1.0.0"}


@app.get("/api/ready")
async def readiness():
    errors = configuration_errors()
    if not errors:
        try:
            await check_storage()
        except Exception:
            errors.append("storage")
    if errors:
        return JSONResponse({"status": "unavailable", "checks": errors}, status_code=503)
    return {"status": "ready"}


if __name__ == "__main__":
    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)
