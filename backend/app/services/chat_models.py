"""Server-owned aliases shared by discovery and request validation."""
import os

from app import config
from app.models.schemas import ModelInfo
from app.services.openrouter_service import OPENROUTER_MODELS


SUPPORTED_IDS = frozenset({"gemini-flash", "gemini-pro", "grok", "groq", *OPENROUTER_MODELS})


def has_key(provider: str) -> bool:
    key = os.getenv(f"{provider}_API_KEY", "").strip()
    return bool(key) and not key.startswith("YOUR_") and all(32 < ord(c) < 127 for c in key)


def configured_models() -> dict[str, ModelInfo]:
    """A configured key indicates deployment intent, not a provider health check."""
    models: dict[str, ModelInfo] = {}

    def add(alias: str, name: str, provider: str):
        models[alias] = ModelInfo(
            id=alias, name=f"{provider} · {name}", is_local=False,
            description=f"Your question and relevant document excerpts are sent to {provider}.",
        )

    if has_key("GEMINI") and config.GEMINI_MODEL.strip():
        add("gemini-flash", config.GEMINI_MODEL, "Google")
        if config.GEMINI_PRO_MODEL.strip() and config.GEMINI_PRO_MODEL != config.GEMINI_MODEL:
            add("gemini-pro", config.GEMINI_PRO_MODEL, "Google")
    if has_key("OPENROUTER"):
        for model in OPENROUTER_MODELS:
            add(model, model, "OpenRouter")
    for alias, provider in (("grok", "xAI"), ("groq", "Groq")):
        model_name = os.getenv(f"{alias.upper()}_MODEL", "").strip()
        if model_name and has_key(alias.upper()):
            add(alias, model_name, provider)
    return models
