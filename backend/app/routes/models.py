from fastapi import APIRouter, HTTPException

from app.models.schemas import ModelInfo
from app.services.chat_models import configured_models

router = APIRouter()


@router.get("/models")
async def get_models() -> list[ModelInfo]:
    return list(configured_models().values())


# OpenRouter model IDs include a slash.
@router.get("/models/{model_id:path}")
async def get_model_info(model_id: str) -> ModelInfo:
    model = configured_models().get(model_id)
    if model is None:
        raise HTTPException(status_code=404, detail="Model not found")
    return model
