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

# AI Model Retry Configuration
MAX_RETRIES = int(os.getenv("MAX_RETRIES", "3"))  # Max retry attempts for model errors
INITIAL_RETRY_DELAY = int(os.getenv("INITIAL_RETRY_DELAY", "2"))  # Initial delay in seconds
MAX_RETRY_DELAY = int(os.getenv("MAX_RETRY_DELAY", "10"))  # Maximum delay in seconds
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.6-flash")
GEMINI_PRO_MODEL = os.getenv("GEMINI_PRO_MODEL", GEMINI_MODEL)
EMBEDDING_MODEL = os.getenv("EMBEDDING_MODEL", "models/gemini-embedding-001")
FALLBACK_MODEL = os.getenv("FALLBACK_MODEL", GEMINI_MODEL)  # Fallback model when primary fails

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
