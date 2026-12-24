from fastapi import APIRouter, HTTPException

from app.models.schemas import ModelInfo
from app.services.chat_models import discover_models
from app.services.openrouter_service import OpenRouterError

router = APIRouter()


def _http_error(error: OpenRouterError) -> HTTPException:
    return HTTPException(status_code=error.status_code, detail=error.detail)


@router.get("/models", response_model=list[ModelInfo])
async def get_models():
    try:
        return await discover_models()
    except OpenRouterError as error:
        raise _http_error(error) from None


# OpenRouter model IDs include a slash.
@router.get("/models/{model_id:path}", response_model=ModelInfo)
async def get_model_info(model_id: str):
    try:
        models = await discover_models()
    except OpenRouterError as error:
        raise _http_error(error) from None
    for model in models:
        if model.id == model_id:
            return model
    raise HTTPException(status_code=404, detail="Model not found")
