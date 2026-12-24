"""Server-owned free model discovery and configuration helpers."""

from __future__ import annotations

import os

from app.models.schemas import ModelInfo
from app.services.openrouter_service import (
    FreeModel,
    require_configuration,
    valid_api_key,
    get_registry,
)


def has_key(provider: str) -> bool:
    key = os.getenv(f"{provider}_API_KEY", "")
    if provider == "OPENROUTER":
        return valid_api_key(key)
    return valid_api_key(key)


def model_info(model: FreeModel) -> ModelInfo:
    return ModelInfo(
        id=model.id,
        name=model.name,
        description=model.description,
        is_local=False,
        context_length=model.context_length,
        input_modalities=list(model.input_modalities),
        curated=model.curated,
    )


async def discover_models() -> list[ModelInfo]:
    """Return curated free models only after live catalog verification."""
    require_configuration()
    models = await get_registry().curated_models()
    return [model_info(model) for model in models]
