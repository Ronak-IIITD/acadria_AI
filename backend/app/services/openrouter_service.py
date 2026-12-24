"""Server-side OpenRouter transport for explicitly free chat models.

The registry is fetched from ``/models`` and every model is verified before it
can be used: a free id, zero prompt/completion pricing (and zero for every
reported price field), text output, text input and, when present, a chat
completions endpoint. Unverified or paid models fail closed.
"""

from __future__ import annotations

import json
import logging
import math
import os
import re
import time
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import Any, AsyncIterator, Callable
from urllib.parse import urlsplit

import httpx

from app import config

logger = logging.getLogger(__name__)

FREE_ROUTER_ID = "openrouter/free"
DEFAULT_MODEL = FREE_ROUTER_ID
NON_CHAT_MODEL_IDS = frozenset({
    "perplexity/pplx-decider-v1.3:free",
    "perplexity/pplx-decider-flash-v1.3:free",
})
# Ordered curated selector. Entries are shown only after live verification.
CURATED_MODEL_IDS = (
    FREE_ROUTER_ID,
    "~z-ai/glm-latest:free",
    "nvidia/nemotron-3.5-super-vl:free",
    "nvidia/nemotron-3.5-lightning:free",
    "google/gemma-4-31b-it:free",
)
# Compatibility name for callers that only need candidate IDs.
OPENROUTER_MODELS = CURATED_MODEL_IDS

CURATED_METADATA = {
    FREE_ROUTER_ID: (
        "Auto · Free Models Router",
        "Automatically routes to an available free model. Your question and selected excerpts are sent to OpenRouter.",
    ),
    "~z-ai/glm-latest:free": (
        "Z.ai · GLM Latest (free)",
        "Free text model via OpenRouter. Your question and selected excerpts are sent to OpenRouter.",
    ),
    "nvidia/nemotron-3.5-super-vl:free": (
        "NVIDIA · Nemotron 3.5 Super VL (free)",
        "Free multimodal-input text model via OpenRouter. Your question and selected excerpts are sent to OpenRouter.",
    ),
    "nvidia/nemotron-3.5-lightning:free": (
        "NVIDIA · Nemotron 3.5 Lightning (free)",
        "Free text model via OpenRouter. Your question and selected excerpts are sent to OpenRouter.",
    ),
    "google/gemma-4-31b-it:free": (
        "Google · Gemma 4 31B (free)",
        "Free text model via OpenRouter. Your question and selected excerpts are sent to OpenRouter.",
    ),
}

ANSWER_GUIDANCE = (
    "Help the student accomplish what they asked for as well as you can. "
    "Follow their instructions and use your judgment about the most useful response. "
    "Be clear about what the evidence supports and what remains uncertain."
)


class OpenRouterError(Exception):
    def __init__(
        self,
        status_code: int,
        error: str,
        message: str,
        suggestion: str,
        retry_after: int | None = None,
        *,
        retryable: bool = False,
        reason: str | None = None,
    ):
        self.status_code = status_code
        self.retryable = retryable
        self.detail: dict[str, Any] = {
            "error": error,
            "message": message,
            "suggestion": suggestion,
        }
        if retry_after is not None:
            self.detail["retry_after"] = retry_after
        if reason is not None:
            self.detail["reason"] = reason
        super().__init__(message)


@dataclass(frozen=True)
class OpenRouterSettings:
    api_key: str
    base_url: str
    default_model: str
    free_only: bool
    cache_ttl: float
    max_requests_per_minute: int
    max_requests_per_day: int
    request_timeout: float
    max_output_tokens: int
    max_retries: int
    user_daily_message_limit: int


def _env(name: str, fallback: Any) -> str:
    value = os.environ.get(name)
    if value is None or not value.strip():
        return str(fallback)
    return value.strip()


def _env_number(name: str, fallback: Any, kind: type, *, minimum: float | None = None):
    raw = _env(name, fallback)
    try:
        value = kind(raw)
    except (TypeError, ValueError):
        raise _config_error("OpenRouter configuration contains an invalid number.") from None
    if not math.isfinite(float(value)) or (minimum is not None and value < minimum):
        raise _config_error("OpenRouter configuration contains an invalid number.")
    return value


def _env_bool(name: str, fallback: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return bool(fallback)
    return raw.strip().lower() in ("1", "true", "yes", "on")


def default_model() -> str:
    return _env("OPENROUTER_DEFAULT_MODEL", getattr(config, "OPENROUTER_DEFAULT_MODEL", DEFAULT_MODEL)) or DEFAULT_MODEL


def get_settings() -> OpenRouterSettings:
    default_base = getattr(config, "OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1")
    base_url = _env("OPENROUTER_BASE_URL", default_base).rstrip("/")
    return OpenRouterSettings(
        api_key=os.environ.get("OPENROUTER_API_KEY", "").strip(),
        base_url=base_url,
        default_model=default_model(),
        free_only=_env_bool(
            "OPENROUTER_FREE_MODELS_ONLY",
            getattr(config, "OPENROUTER_FREE_MODELS_ONLY", True),
        ),
        cache_ttl=_env_number(
            "OPENROUTER_MODEL_CACHE_TTL_SECONDS",
            getattr(config, "OPENROUTER_MODEL_CACHE_TTL_SECONDS", 900),
            float, minimum=0,
        ),
        max_requests_per_minute=_env_number(
            "OPENROUTER_MAX_REQUESTS_PER_MINUTE",
            getattr(config, "OPENROUTER_MAX_REQUESTS_PER_MINUTE", 20),
            int, minimum=0,
        ),
        max_requests_per_day=_env_number(
            "OPENROUTER_MAX_REQUESTS_PER_DAY",
            getattr(config, "OPENROUTER_MAX_REQUESTS_PER_DAY", 50),
            int, minimum=0,
        ),
        request_timeout=_env_number(
            "OPENROUTER_REQUEST_TIMEOUT_SECONDS",
            getattr(config, "OPENROUTER_REQUEST_TIMEOUT_SECONDS", 90),
            float, minimum=1,
        ),
        max_output_tokens=_env_number(
            "OPENROUTER_MAX_OUTPUT_TOKENS",
            getattr(config, "OPENROUTER_MAX_OUTPUT_TOKENS", 2048),
            int, minimum=1,
        ),
        max_retries=_env_number(
            "AI_MAX_RETRIES",
            getattr(config, "AI_MAX_RETRIES", 1),
            int, minimum=0,
        ),
        user_daily_message_limit=_env_number(
            "AI_USER_DAILY_MESSAGE_LIMIT",
            getattr(config, "AI_USER_DAILY_MESSAGE_LIMIT", 5),
            int, minimum=0,
        ),
    )


def valid_api_key(api_key: str | None = None) -> bool:
    key = os.environ.get("OPENROUTER_API_KEY", "") if api_key is None else api_key
    key = key.strip() if isinstance(key, str) else ""
    return bool(key) and not key.startswith("YOUR_") and all(32 < ord(char) < 127 for char in key)


def _config_error(message: str = "OpenRouter is not configured on the server.") -> OpenRouterError:
    return OpenRouterError(
        503,
        "provider_configuration",
        message,
        "Ask the site administrator to configure free OpenRouter access.",
    )


def _provider_error(
    status: int,
    *,
    retry_after: int | None = None,
    retryable: bool | None = None,
) -> OpenRouterError:
    if status in (401, 402, 403):
        return OpenRouterError(
            503, "provider_configuration", "The AI service is not configured correctly.",
            "Please try again later or select another model.",
        )
    if status == 404:
        return OpenRouterError(
            503, "model_unavailable", "No free endpoint is available for the selected model.",
            "Please try again later or select another model.",
        )
    if status in (408, 504, 524):
        return OpenRouterError(
            504, "provider_timeout", "The AI service took too long to respond.",
            "Please try again in a moment or select another model.",
        )
    if status in (429, 500, 502, 503, 529):
        return OpenRouterError(
            429 if status == 429 else 503, "model_overload",
            "The selected model is temporarily busy or has reached its free usage limit.",
            "Please try again later or select another model.",
            retry_after=retry_after,
            retryable=True,
        )
    return OpenRouterError(
        502, "provider_error", "The AI service could not provide a valid text response.",
        "Please try again or select another model.",
        retryable=bool(retryable),
    )


def _retry_after_value(headers: Any) -> int | None:
    try:
        raw = headers.get("retry-after") if headers is not None else None
    except Exception:
        return None
    if not raw or not str(raw).strip().isdigit():
        return None
    value = int(str(raw).strip())
    return value if 0 <= value <= 86400 else None


def _validate_base_url(base_url: str) -> None:
    try:
        parsed = urlsplit(base_url)
    except ValueError:
        raise _config_error("OpenRouter configuration contains an invalid base URL.") from None
    if (
        parsed.scheme not in ("http", "https")
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
    ):
        raise _config_error("OpenRouter configuration contains an invalid base URL.")
    if parsed.scheme != "https" and parsed.hostname not in ("localhost", "127.0.0.1", "::1"):
        raise _config_error("OpenRouter base URL must use HTTPS.")


def require_configuration(settings: OpenRouterSettings | None = None) -> OpenRouterSettings:
    settings = settings or get_settings()
    if not settings.free_only:
        raise _config_error("OPENROUTER_FREE_MODELS_ONLY must remain enabled.")
    _validate_base_url(settings.base_url)
    if not valid_api_key(settings.api_key):
        raise _config_error(
            "OpenRouter is not configured. Set OPENROUTER_API_KEY on the server."
        )
    return settings


def _invalid_model(reason: str, *, non_chat: bool = False) -> OpenRouterError:
    if non_chat:
        return OpenRouterError(
            422, "model_not_for_chat",
            "This model does not generate chat responses.",
            "This model uses a specialized API such as the Decisions API. Select a free chat model from the model picker.",
            reason="not_chat_model",
        )
    return OpenRouterError(
        422, "unsupported_model", "This chat model is not supported.",
        "Select a verified free chat model from the model picker.",
        reason=reason,
    )


def validate_free_model_id(model: Any) -> str:
    """Cheap, fail-closed validation before any network call."""
    if not isinstance(model, str):
        raise _invalid_model("unverified")
    if len(model) > 200 or any(ord(char) < 32 or ord(char) == 127 for char in model):
        raise _invalid_model("unverified")
    model = model.strip()
    if not model or any(char.isspace() for char in model):
        raise _invalid_model("unverified")
    if model in NON_CHAT_MODEL_IDS:
        raise _invalid_model("not_chat", non_chat=True)
    if model == FREE_ROUTER_ID:
        return model
    if (
        not model.endswith(":free")
        or model.count(":") != 1
        or "/" not in model
        or model.startswith("/")
        or model.endswith("/:free")
        or not re.fullmatch(r"[A-Za-z0-9~._/-]+:free", model)
    ):
        raise _invalid_model("paid_or_not_free")
    return model


def _price_is_zero(value: Any) -> bool:
    if isinstance(value, bool) or value is None:
        return False
    try:
        decimal = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        return False
    return decimal.is_finite() and decimal == 0


@dataclass(frozen=True)
class FreeModel:
    id: str
    name: str
    description: str
    context_length: int | None = None
    input_modalities: tuple[str, ...] = ("text",)
    output_modalities: tuple[str, ...] = ("text",)
    supported_parameters: tuple[str, ...] = ()
    curated: bool = False


def free_model_from_catalog_entry(entry: Any) -> FreeModel | None:
    """Return a verified free chat model, or None when anything is unverified."""
    if not isinstance(entry, dict):
        return None
    model_id = entry.get("id")
    try:
        model_id = validate_free_model_id(model_id)
    except OpenRouterError:
        return None

    pricing = entry.get("pricing")
    if not isinstance(pricing, dict):
        return None
    if "prompt" not in pricing or "completion" not in pricing:
        return None
    for value in pricing.values():
        if not _price_is_zero(value):
            return None

    architecture = entry.get("architecture")
    if not isinstance(architecture, dict):
        return None
    modality = architecture.get("modality")
    if (
        not isinstance(modality, str)
        or modality.count("->") != 1
        or not modality.split("->", 1)[1].strip() == "text"
        or "text" not in {part.strip() for part in modality.split("->", 1)[0].split("+")}
    ):
        return None
    outputs = architecture.get("output_modalities")
    inputs = architecture.get("input_modalities")
    if (
        not isinstance(outputs, list)
        or not outputs
        or any(not isinstance(item, str) or not item.strip() for item in outputs)
        or set(outputs) != {"text"}
    ):
        return None
    if (
        not isinstance(inputs, list)
        or not inputs
        or any(not isinstance(item, str) or not item.strip() for item in inputs)
        or "text" not in inputs
    ):
        return None
    endpoints = entry.get("endpoints")
    if (
        not isinstance(endpoints, list)
        or not endpoints
        or any(not isinstance(endpoint, str) or not endpoint.strip() for endpoint in endpoints)
    ):
        return None
    def _is_chat_endpoint(endpoint: str) -> bool:
        try:
            return urlsplit(endpoint).path.rstrip("/").endswith("/chat/completions")
        except ValueError:
            return False

    if not any(_is_chat_endpoint(endpoint) for endpoint in endpoints):
        return None

    context_length = entry.get("context_length")
    if context_length is not None and (
        isinstance(context_length, bool) or not isinstance(context_length, int) or context_length <= 0
    ):
        return None
    supported_parameters = entry.get("supported_parameters")
    if supported_parameters is not None and (
        not isinstance(supported_parameters, list)
        or any(not isinstance(item, str) for item in supported_parameters)
    ):
        return None

    curated = model_id in CURATED_MODEL_IDS
    if curated:
        name, description = CURATED_METADATA[model_id]
    else:
        raw_name = entry.get("name")
        name = raw_name.strip()[:120] if isinstance(raw_name, str) and raw_name.strip() else model_id
        description = "Free chat model via OpenRouter. Your question and selected excerpts are sent to OpenRouter."
    return FreeModel(
        id=model_id,
        name=name,
        description=description,
        context_length=context_length,
        input_modalities=tuple(inputs),
        output_modalities=tuple(outputs),
        supported_parameters=tuple(supported_parameters or ()),
        curated=curated,
    )


def _monotonic() -> float:
    return time.monotonic()


class ModelRegistry:
    """Cached live free-model registry. Unverified or failed refreshes fail closed."""

    def __init__(self):
        self._models: dict[str, FreeModel] = {}
        self._entries: dict[str, dict] = {}
        self._fetched_at: float | None = None
        self._lock = None
        self._lock_loop = None

    def clear(self) -> None:
        self._models = {}
        self._entries = {}
        self._fetched_at = None

    def _get_lock(self):
        import asyncio

        loop = asyncio.get_running_loop()
        if self._lock is None or self._lock_loop is not loop:
            self._lock = asyncio.Lock()
            self._lock_loop = loop
        return self._lock

    def cached(self) -> tuple[FreeModel, ...] | None:
        return tuple(self._models.values()) if self._fetched_at is not None else None

    async def _fetch_catalog(self, settings: OpenRouterSettings) -> list[dict]:
        headers = {"Accept": "application/json", "User-Agent": "Acadira/1.0"}
        if valid_api_key(settings.api_key):
            headers["Authorization"] = f"Bearer {settings.api_key}"
        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(min(settings.request_timeout, 20.0), connect=min(10.0, settings.request_timeout)),
                follow_redirects=False,
            ) as client:
                response = await client.get(f"{settings.base_url}/models", headers=headers)
        except httpx.TimeoutException:
            raise OpenRouterError(
                504, "provider_timeout", "Could not verify free model availability in time.",
                "Please try again in a moment.",
                retryable=True,
            ) from None
        except httpx.HTTPError:
            raise OpenRouterError(
                503, "model_catalog_unavailable", "Could not verify free model availability.",
                "Please try again in a moment.", retryable=True,
            ) from None
        if not response.is_success:
            if response.status_code in (401, 402, 403):
                raise _provider_error(response.status_code)
            if response.status_code == 429:
                raise OpenRouterError(
                    429, "model_catalog_unavailable",
                    "The free model catalog is temporarily rate limited.",
                    "Please try again in a moment.",
                    retry_after=_retry_after_value(response.headers) or 30,
                    retryable=True,
                )
            raise OpenRouterError(
                503, "model_catalog_unavailable", "Could not verify free model availability.",
                "Please try again in a moment.", retryable=True,
            )
        try:
            payload = response.json()
        except (ValueError, UnicodeError):
            raise OpenRouterError(
                503, "model_catalog_unavailable", "The free model catalog response was invalid.",
                "Please try again in a moment.",
            ) from None
        data = payload.get("data") if isinstance(payload, dict) else None
        if not isinstance(data, list):
            raise OpenRouterError(
                503, "model_catalog_unavailable", "The free model catalog response was invalid.",
                "Please try again in a moment.",
            )
        return [entry for entry in data if isinstance(entry, dict)]

    async def list_models(self) -> tuple[FreeModel, ...]:
        settings = get_settings()
        now = _monotonic()
        if (
            self._fetched_at is not None
            and settings.cache_ttl > 0
            and now - self._fetched_at < settings.cache_ttl
        ):
            return tuple(self._models.values())
        async with self._get_lock():
            now = _monotonic()
            if (
                self._fetched_at is not None
                and settings.cache_ttl > 0
                and now - self._fetched_at < settings.cache_ttl
            ):
                return tuple(self._models.values())
            entries = await self._fetch_catalog(settings)
            verified: dict[str, FreeModel] = {}
            known: dict[str, dict] = {}
            for entry in entries:
                model_id = entry.get("id")
                if isinstance(model_id, str):
                    known[model_id] = entry
                parsed = free_model_from_catalog_entry(entry)
                if parsed is not None:
                    verified[parsed.id] = parsed
            self._models = verified
            self._entries = known
            self._fetched_at = _monotonic()
            return tuple(verified.values())

    async def validate_chat_model(self, model: Any) -> FreeModel:
        model_id = validate_free_model_id(model)
        models = {item.id: item for item in await self.list_models()}
        if model_id in models:
            return models[model_id]
        entry = self._entries.get(model_id)
        if isinstance(entry, dict):
            outputs = entry.get("architecture", {}).get("output_modalities") if isinstance(entry.get("architecture"), dict) else None
            if isinstance(outputs, list) and outputs and "text" not in outputs:
                raise _invalid_model("not_chat", non_chat=True)
            pricing = entry.get("pricing")
            if isinstance(pricing, dict) and any(not _price_is_zero(value) for value in pricing.values()):
                raise _invalid_model("paid")
            raise _invalid_model("unverified")
        raise _invalid_model("unverified")

    async def curated_models(self) -> list[FreeModel]:
        verified = {item.id: item for item in await self.list_models()}
        return [verified[model_id] for model_id in CURATED_MODEL_IDS if model_id in verified]


_registry = ModelRegistry()


def get_registry() -> ModelRegistry:
    return _registry


def reset_openrouter_cache() -> None:
    _registry.clear()


def _assistant_text(payload: object) -> tuple[str, dict]:
    if not isinstance(payload, dict):
        raise _provider_error(0)
    if payload.get("error") is not None:
        error = payload["error"]
        code = error.get("code") if isinstance(error, dict) else None
        status = code if isinstance(code, int) else 0
        raise _provider_error(status)
    choices = payload.get("choices")
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        raise _provider_error(0)
    if choices[0].get("finish_reason") == "length":
        raise OpenRouterError(
            502, "provider_error", "The model stopped before completing the answer.",
            "Try a shorter request or split the question into parts.",
        )
    message = choices[0].get("message")
    if not isinstance(message, dict) or message.get("role") != "assistant":
        raise _provider_error(0)
    content = message.get("content")
    if isinstance(content, list):
        parts = []
        for part in content:
            if not isinstance(part, dict):
                raise _provider_error(0)
            if part.get("type") == "text":
                if not isinstance(part.get("text"), str):
                    raise _provider_error(0)
                parts.append(part["text"].strip())
        content = "\n".join(parts)
    if not isinstance(content, str) or not content.strip():
        raise _provider_error(0)
    return content.strip(), _safe_usage(payload.get("usage"))


def _safe_usage(usage: Any) -> dict[str, int | float]:
    if not isinstance(usage, dict):
        return {}
    safe: dict[str, int | float] = {}
    for key in ("prompt_tokens", "completion_tokens", "total_tokens", "cost"):
        value = usage.get(key)
        if isinstance(value, bool) or value is None:
            continue
        if isinstance(value, (int, float)) and math.isfinite(float(value)) and value >= 0:
            safe[key] = value
        elif isinstance(value, str):
            try:
                number = float(value)
            except ValueError:
                continue
            if math.isfinite(number) and number >= 0:
                safe[key] = int(number) if number.is_integer() else number
    return safe


def _headers(settings: OpenRouterSettings) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {settings.api_key}",
        "Content-Type": "application/json",
        "Accept": "application/json",
        "X-Title": "Acadira AI",
    }


def _chat_payload(model: str, prompt: str, settings: OpenRouterSettings, reasoning: bool | None, stream: bool) -> dict:
    body: dict[str, Any] = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "max_tokens": settings.max_output_tokens,
        "stream": stream,
        "provider": {
            "allow_fallbacks": False,
            "data_collection": "deny",
            "max_price": {"prompt": 0, "completion": 0, "request": 0},
        },
    }
    if stream:
        body["stream_options"] = {"include_usage": True}
    if reasoning is not None:
        body["reasoning"] = {"enabled": bool(reasoning)}
    return body


def _extract_text_parts(value: Any) -> str | None:
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        parts = []
        for part in value:
            if not isinstance(part, dict):
                return None
            if part.get("type") == "text":
                if not isinstance(part.get("text"), str):
                    return None
                parts.append(part["text"])
        return "".join(parts)
    return None


async def openrouter_chat_completion(
    model: str,
    prompt: str,
    *,
    reasoning: bool | None = None,
) -> tuple[str, dict]:
    settings = require_configuration()
    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(settings.request_timeout, connect=min(10.0, settings.request_timeout)),
            follow_redirects=False,
        ) as client:
            response = await client.post(
                f"{settings.base_url}/chat/completions",
                headers=_headers(settings),
                json=_chat_payload(model, prompt, settings, reasoning, False),
            )
    except httpx.TimeoutException:
        raise _provider_error(504) from None
    except httpx.HTTPError:
        raise OpenRouterError(
            502, "provider_error", "The AI service could not be reached.",
            "Please try again or select another model.", retryable=True,
        ) from None
    if not response.is_success:
        raise _provider_error(
            response.status_code,
            retry_after=_retry_after_value(response.headers),
        )
    try:
        payload = response.json()
    except (ValueError, UnicodeError):
        raise _provider_error(0) from None
    return _assistant_text(payload)


async def stream_openrouter_chat(
    model: str,
    prompt: str,
    *,
    reasoning: bool | None = None,
    usage_out: dict | None = None,
    on_usage: Callable[[dict], None] | None = None,
) -> AsyncIterator[str]:
    settings = require_configuration()
    got_content = False
    finish_reason = None
    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(settings.request_timeout, connect=min(10.0, settings.request_timeout)),
            follow_redirects=False,
        ) as client:
            async with client.stream(
                "POST",
                f"{settings.base_url}/chat/completions",
                headers=_headers(settings),
                json=_chat_payload(model, prompt, settings, reasoning, True),
            ) as response:
                if not response.is_success:
                    raise _provider_error(
                        response.status_code,
                        retry_after=_retry_after_value(response.headers),
                    )
                async for line in response.aiter_lines():
                    if not line or line.startswith(":"):
                        continue
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if not data:
                        continue
                    if data == "[DONE]":
                        break
                    try:
                        payload = json.loads(data)
                    except (ValueError, TypeError):
                        raise _provider_error(0) from None
                    if not isinstance(payload, dict):
                        raise _provider_error(0)
                    if payload.get("error") is not None:
                        error = payload["error"]
                        code = error.get("code") if isinstance(error, dict) else None
                        raise _provider_error(code if isinstance(code, int) else 0)
                    usage = _safe_usage(payload.get("usage"))
                    if usage:
                        if usage_out is not None:
                            usage_out.clear()
                            usage_out.update(usage)
                        if on_usage is not None:
                            on_usage(usage)
                    choices = payload.get("choices")
                    if not isinstance(choices, list):
                        continue
                    if not choices:
                        continue
                    choice = choices[0]
                    if not isinstance(choice, dict):
                        continue
                    if choice.get("finish_reason") is not None:
                        finish_reason = choice.get("finish_reason")
                    delta = choice.get("delta")
                    if not isinstance(delta, dict):
                        continue
                    content = _extract_text_parts(delta.get("content"))
                    if content:
                        got_content = True
                        yield content
    except httpx.TimeoutException:
        raise _provider_error(504) from None
    except httpx.HTTPError:
        raise OpenRouterError(
            502, "provider_error", "The AI service could not be reached.",
            "Please try again or select another model.", retryable=True,
        ) from None
    if finish_reason == "length":
        raise OpenRouterError(
            502, "provider_error", "The model stopped before completing the answer.",
            "Try a shorter request or split the question into parts.",
        )
    if not got_content:
        raise _provider_error(0)


async def generate_openrouter_answer(
    model: str,
    prompt: str,
    *,
    reasoning: bool | None = None,
    metadata: dict | None = None,
) -> str:
    """Compatibility entry point routed through the centralized gateway."""
    from app.services.inference_gateway import get_gateway

    outcome = await get_gateway().complete_text(model, prompt, reasoning=reasoning)
    if metadata is not None:
        metadata.update(outcome.metadata)
    return outcome.text


async def stream_openrouter_answer(
    model: str,
    prompt: str,
    *,
    reasoning: bool | None = None,
):
    """Compatibility streaming entry point routed through the gateway."""
    from app.services.inference_gateway import get_gateway

    async for chunk in get_gateway().stream_text(model, prompt, reasoning=reasoning):
        yield chunk
