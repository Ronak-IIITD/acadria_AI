"""
Configuration settings for the StudySync AI backend.
"""

import os
from pathlib import Path
from typing import List

# File Upload Limits
MAX_FILE_SIZE_MB = int(os.getenv("MAX_FILE_SIZE_MB", "50"))  # 50 MB default
MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024  # Derived from MB env var
MAX_FILES_PER_REQUEST = int(os.getenv("MAX_FILES_PER_REQUEST", "100"))  # 100 files max
MAX_DOCUMENTS_PER_USER = int(os.getenv("MAX_DOCUMENTS_PER_USER", "100"))  # 100 docs per user
MAX_CHUNK_SIZE_CHARS = int(os.getenv("MAX_CHUNK_SIZE_CHARS", "2000"))  # Max chunk size for RAG
MAX_CONTEXT_CHARS = int(os.getenv("MAX_CONTEXT_CHARS", "50000"))  # Max context sent to AI

# Supported file types (MIME types)
SUPPORTED_FILE_TYPES = [
    "application/pdf",
    "text/plain",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",  # .docx
    "text/markdown",
    "application/rtf",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",  # .pptx
    "image/png",
    "image/jpeg",
]

SUPPORTED_EXTENSIONS = ["pdf", "txt", "docx", "md", "rtf", "pptx", "png", "jpg", "jpeg"]

# Magic bytes for file signature validation (first 4-8 bytes)
# TXT/MD/RTF have no specific magic bytes
FILE_SIGNATURES = {
    "pdf": b"%PDF",
    "docx": b"PK\x03\x04",  # Office Open XML signature
    "png": b"\x89PNG\r\n\x1a\n",
    "jpg": b"\xff\xd8\xff",
    "jpeg": b"\xff\xd8\xff",
}

# Local OCR (Tesseract-compatible CLI). No hosted OCR is called.
OCR_BIN = os.getenv("ACADIRA_OCR_BIN", "tesseract")
OCR_TESSDATA = os.getenv("ACADIRA_OCR_TESSDATA", "")
OCR_LANGUAGE = os.getenv("ACADIRA_OCR_LANGUAGE", "eng")
OCR_TIMEOUT_SECONDS = float(os.getenv("ACADIRA_OCR_TIMEOUT_SECONDS", "20"))
OCR_MAX_OUTPUT_BYTES = int(os.getenv("ACADIRA_OCR_MAX_OUTPUT_BYTES", "4000000"))
OCR_MAX_IMAGE_PIXELS = int(os.getenv("ACADIRA_OCR_MAX_IMAGE_PIXELS", "25000000"))
OCR_RENDER_DPI = int(os.getenv("ACADIRA_OCR_RENDER_DPI", "144"))

# Query Validation
MAX_QUERY_LENGTH = int(os.getenv("MAX_QUERY_LENGTH", "5000"))  # 5000 chars
MIN_QUERY_LENGTH = int(os.getenv("MIN_QUERY_LENGTH", "1"))

# API Configuration
BACKEND_PORT = int(os.getenv("PORT", "8000"))
BACKEND_HOST = os.getenv("HOST", "0.0.0.0")
ALLOWED_ORIGINS = os.getenv(
    "ALLOWED_ORIGINS", "http://localhost:3000,http://localhost:3174"
).split(",")

# Clerk Configuration
CLERK_JWT_ISSUER = os.getenv("CLERK_JWT_ISSUER", "")
CLERK_JWT_AUDIENCE = os.getenv("CLERK_JWT_AUDIENCE", "")
CLERK_JWT_SECRET = os.getenv("CLERK_JWT_SECRET", "")

# Embeddings (document retrieval only; LLM inference is OpenRouter free models)
EMBEDDING_MODEL = os.getenv("EMBEDDING_MODEL", "models/gemini-embedding-001")

# OpenRouter free-only inference. No paid models or local models are configured.
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "")
OPENROUTER_BASE_URL = os.getenv("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1").rstrip("/")
OPENROUTER_DEFAULT_MODEL = os.getenv("OPENROUTER_DEFAULT_MODEL", "openrouter/free")
OPENROUTER_FREE_MODELS_ONLY = os.getenv("OPENROUTER_FREE_MODELS_ONLY", "true").strip().lower() in (
    "1", "true", "yes",
)
OPENROUTER_MODEL_CACHE_TTL_SECONDS = float(os.getenv("OPENROUTER_MODEL_CACHE_TTL_SECONDS", "900"))
OPENROUTER_MAX_REQUESTS_PER_MINUTE = int(os.getenv("OPENROUTER_MAX_REQUESTS_PER_MINUTE", "20"))
OPENROUTER_MAX_REQUESTS_PER_DAY = int(os.getenv("OPENROUTER_MAX_REQUESTS_PER_DAY", "50"))
OPENROUTER_REQUEST_TIMEOUT_SECONDS = float(os.getenv("OPENROUTER_REQUEST_TIMEOUT_SECONDS", "90"))
OPENROUTER_MAX_OUTPUT_TOKENS = int(os.getenv("OPENROUTER_MAX_OUTPUT_TOKENS", "2048"))
AI_USER_DAILY_MESSAGE_LIMIT = int(os.getenv("AI_USER_DAILY_MESSAGE_LIMIT", "5"))
AI_MAX_RETRIES = int(os.getenv("AI_MAX_RETRIES", "1"))
STUDY_OPENROUTER_MODEL = os.getenv("STUDY_OPENROUTER_MODEL", "")

# Document Processing Limits
MAX_PAGES_PER_DOCUMENT = int(os.getenv("MAX_PAGES_PER_DOCUMENT", "500"))  # Prevent OOM on huge PDFs
MAX_EXTRACTION_CHARS_PER_PAGE = int(os.getenv("MAX_EXTRACTION_CHARS_PER_PAGE", "5000"))  # Per-page limit
MAX_TOTAL_EXTRACTION_CHARS = int(os.getenv("MAX_TOTAL_EXTRACTION_CHARS", "200000"))  # Total doc extraction limit

# Advanced RAG v2. Disabled by default: every route keeps using the existing store.
RAG_V2_ENABLED = os.getenv("RAG_V2_ENABLED", "false").strip().lower() in ("1", "true", "yes")
RAG_V2_DATABASE_URL = os.getenv("RAG_V2_DATABASE_URL", "")
RAG_V2_ORIGINAL_ROOT = os.getenv(
    "RAG_V2_ORIGINAL_ROOT", str(Path(os.getenv("ACADIRA_DATA_DIR") or Path(__file__).resolve().parents[1] / "data") / "rag_v2")
)
RAG_V2_LEASE_SECONDS = float(os.getenv("RAG_V2_LEASE_SECONDS", "60"))
RAG_V2_JOB_TIMEOUT_SECONDS = float(os.getenv("RAG_V2_JOB_TIMEOUT_SECONDS", "120"))
RAG_V2_WORKER_POLL_SECONDS = float(os.getenv("RAG_V2_WORKER_POLL_SECONDS", "2"))
RAG_V2_EMBEDDING_BATCH_SIZE = int(os.getenv("RAG_V2_EMBEDDING_BATCH_SIZE", "16"))
RAG_V2_CHAT_ENABLED = os.getenv("RAG_V2_CHAT_ENABLED", "false").strip().lower() in (
    "1", "true", "yes",
)
RAG_V2_PLANNING_ENABLED = os.getenv("RAG_V2_PLANNING_ENABLED", "false").strip().lower() in (
    "1", "true", "yes",
)
RAG_V2_COMPARISON_ENABLED = os.getenv("RAG_V2_COMPARISON_ENABLED", "false").strip().lower() in (
    "1", "true", "yes",
)
RAG_V2_STUDY_ENABLED = os.getenv("RAG_V2_STUDY_ENABLED", "false").strip().lower() in (
    "1", "true", "yes",
)
