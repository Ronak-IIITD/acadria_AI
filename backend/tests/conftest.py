import sys
import types
from pathlib import Path


# Ensure `import app...` works when running pytest from backend/
BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))


# Lightweight stubs for optional external dependencies so tests stay isolated.
if "openai" not in sys.modules:
    openai_stub = types.ModuleType("openai")

    class _OpenAI:
        def __init__(self, *args, **kwargs):
            pass

    class _AsyncOpenAI:
        def __init__(self, *args, **kwargs):
            pass

    setattr(openai_stub, "OpenAI", _OpenAI)
    setattr(openai_stub, "AsyncOpenAI", _AsyncOpenAI)
    sys.modules["openai"] = openai_stub


if "google.generativeai" not in sys.modules:
    google_pkg = sys.modules.get("google")
    if google_pkg is None:
        google_pkg = types.ModuleType("google")
        sys.modules["google"] = google_pkg

    generativeai_stub = types.ModuleType("google.generativeai")

    def _configure(*args, **kwargs):
        return None

    class _GenerativeModel:
        def __init__(self, *args, **kwargs):
            pass

    class _GenerationConfig:
        def __init__(self, *args, **kwargs):
            pass

    setattr(generativeai_stub, "configure", _configure)
    setattr(generativeai_stub, "GenerativeModel", _GenerativeModel)
    setattr(
        generativeai_stub,
        "types",
        types.SimpleNamespace(GenerationConfig=_GenerationConfig),
    )

    sys.modules["google.generativeai"] = generativeai_stub
    setattr(google_pkg, "generativeai", generativeai_stub)


import copy
import pytest


def _catalog_entry(model_id, **overrides):
    entry = {
        "id": model_id,
        "name": model_id,
        "pricing": {"prompt": "0", "completion": "0"},
        "architecture": {
            "modality": "text->text",
            "input_modalities": ["text"],
            "output_modalities": ["text"],
        },
        "context_length": 100000,
        "endpoints": ["/api/v1/chat/completions"],
        "supported_parameters": ["max_tokens", "temperature"],
    }
    entry.update(overrides)
    return entry


FREE_TEST_MODELS = (
    "openrouter/free",
    "~z-ai/glm-latest:free",
    "nvidia/nemotron-3.5-super-vl:free",
    "nvidia/nemotron-3.5-lightning:free",
    "google/gemma-4-31b-it:free",
    "z-ai/glm-5.3:free",
)


def free_catalog_entries():
    entries = [_catalog_entry(model_id) for model_id in FREE_TEST_MODELS]
    entries.extend([
        _catalog_entry("paid/model"),
        _catalog_entry("paid/model:free", pricing={"prompt": "0.000001", "completion": "0"}),
        _catalog_entry("missing-price/model:free", pricing={"prompt": "0"}),
        _catalog_entry("decisions/model:free", architecture={
            "modality": "text->decisions",
            "input_modalities": ["text"],
            "output_modalities": ["decisions"],
        }),
        _catalog_entry("image/model:free", architecture={
            "modality": "text->image",
            "input_modalities": ["text"],
            "output_modalities": ["image"],
        }),
        _catalog_entry("nonchat-endpoint/model:free", endpoints=["/api/v1/decisions"]),
    ])
    return entries


@pytest.fixture
def free_catalog(monkeypatch):
    """Seed the live free registry without network calls."""
    from app.services import openrouter_service

    entries = free_catalog_entries()

    async def fetch_catalog(settings):
        return copy.deepcopy(entries)

    openrouter_service.reset_openrouter_cache()
    monkeypatch.setattr(openrouter_service.get_registry(), "_fetch_catalog", fetch_catalog)
    yield entries
    openrouter_service.reset_openrouter_cache()


@pytest.fixture(autouse=True)
def reset_ai_state():
    from app.services import openrouter_service
    from app.services.quota import reset_quotas

    openrouter_service.reset_openrouter_cache()
    reset_quotas()
    yield
    openrouter_service.reset_openrouter_cache()
    reset_quotas()
