"""Server-owned aliases shared by discovery and request validation."""
import os

from app.models.schemas import ModelInfo
from app.services.openrouter_service import OPENROUTER_MODELS


SUPPORTED_IDS = frozenset(OPENROUTER_MODELS)


def has_key(provider: str) -> bool:
    key = os.getenv(f"{provider}_API_KEY", "").strip()
    return bool(key) and not key.startswith("YOUR_") and all(32 < ord(c) < 127 for c in key)


def configured_models() -> dict[str, ModelInfo]:
    """A configured key indicates deployment intent, not a provider health check."""
    if not has_key("OPENROUTER"):
        return {}
    return {
        model: ModelInfo(
            id=model, name=f"OpenRouter · {model.split('/', 1)[1].removesuffix(':free')} (free)",
            is_local=False,
            description="Your question and relevant document excerpts are sent to OpenRouter.",
        )
        for model in OPENROUTER_MODELS
    }
