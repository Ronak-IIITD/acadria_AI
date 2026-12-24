"""Local checks only. Verify external providers in a separate authenticated smoke test."""
import asyncio
import os
from pathlib import Path
from tempfile import TemporaryFile
from urllib.parse import urlsplit

from app import config
from app.services.rag_storage import get_data_dir, get_rag_storage_instance


def validate_index_configuration():
    flags = (config.RAG_V2_ENABLED, config.RAG_V2_CHAT_ENABLED, config.RAG_V2_STUDY_ENABLED)
    if len(set(flags)) != 1:
        raise RuntimeError("Enable V2 upload, chat and study together")
    if config.RAG_V2_ENABLED and not config.RAG_V2_DATABASE_URL.strip():
        raise RuntimeError("RAG_V2_DATABASE_URL required")


def secure_origin(value):
    try:
        url = urlsplit(value)
        return bool(url.scheme == "https" and url.hostname and not url.username and not url.password
                    and not (url.path or url.query or url.fragment) and "*" not in value
                    and not any(c.isspace() for c in value) and (url.port or 443))
    except ValueError:
        return False


def _chat_configuration_ok():
    from app.services.openrouter_service import OpenRouterError, require_configuration, validate_free_model_id
    try:
        settings = require_configuration()
        validate_free_model_id(settings.default_model)
        return True
    except OpenRouterError:
        return False


def configuration_errors():
    from app.services.openrouter_service import OpenRouterError, validate_free_model_id
    errors = []
    if (not secure_origin(config.CLERK_JWT_ISSUER)
            or config.CLERK_JWT_ISSUER == "https://your-clerk-issuer"
            or config.CLERK_JWT_AUDIENCE != "convex"):
        errors.append("authentication")
    if os.getenv("ACADIRA_ENV") == "production":
        if not config.ALLOWED_ORIGINS or not all(map(secure_origin, config.ALLOWED_ORIGINS)):
            errors.append("origins")
        if not Path(os.getenv("ACADIRA_DATA_DIR", "")).is_absolute():
            errors.append("data_directory")
        if not config.RAG_V2_ENABLED and not os.getenv("DATABASE_URL", "").strip():
            errors.append("database")
    chat_ok = _chat_configuration_ok()
    if not chat_ok:
        errors.append("chat")
    study = os.getenv("STUDY_OPENROUTER_MODEL", "").strip()
    study_ok = chat_ok
    if study:
        try:
            validate_free_model_id(study)
        except OpenRouterError:
            study_ok = False
    if not study_ok:
        errors.append("study")
    return errors


def _probe(path):
    path.mkdir(mode=0o700, exist_ok=True, parents=True)
    with TemporaryFile(dir=path) as probe:
        probe.write(b"ok")
        probe.flush()


async def check_storage():
    async with asyncio.timeout(8):
        if config.RAG_V2_ENABLED:
            from app.rag.runtime import get_runtime
            runtime = get_runtime()
            await runtime.storage.check_ready()
            path = runtime.originals.root
        else:
            await get_rag_storage_instance().check_ready()
            path = get_data_dir() / "uploads"
        await asyncio.to_thread(_probe, path)
