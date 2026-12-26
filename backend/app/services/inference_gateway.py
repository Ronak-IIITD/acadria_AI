"""Centralized free-only inference gateway.

Every chat, study, and streaming call validates configuration and live free
model eligibility here, enforces provider request quotas, retries transient
errors within bounds, and emits metadata-only logs. No paid or local fallback
exists.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
import logging
import time
from typing import Any, AsyncIterator

from app.services import openrouter_service
from app.services.openrouter_service import (
    OpenRouterError,
    get_registry,
    require_configuration,
)
from app.services.quota import ProviderQuota, get_provider_quota

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class InferenceResult:
    text: str
    model: str
    attempts: int
    latency_ms: int
    usage: dict[str, int | float] = field(default_factory=dict)

    @property
    def metadata(self) -> dict[str, Any]:
        return {
            "model": self.model,
            "attempts": self.attempts,
            "latency_ms": self.latency_ms,
            "usage": dict(self.usage),
        }


def _retry_delay(attempt: int) -> float:
    return min(0.2 * (2 ** attempt), 1.0)


def _safe_error_code(error: OpenRouterError) -> str:
    return str(error.detail.get("error") or "provider_error")


class InferenceGateway:
    def __init__(self, provider_quota: ProviderQuota | None = None):
        self._provider_quota = provider_quota

    @property
    def quota(self) -> ProviderQuota:
        return self._provider_quota or get_provider_quota()

    async def _validate(self, model: str | None):
        settings = require_configuration()
        selected = model or settings.default_model
        verified = await get_registry().validate_chat_model(selected)
        return settings, verified

    async def complete_text(
        self,
        model: str | None,
        prompt: str,
        *,
        reasoning: bool | None = None,
    ) -> InferenceResult:
        settings, verified = await self._validate(model)
        # Transport read timeouts reset on each chunk, including provider keepalives.
        try:
            async with asyncio.timeout(settings.request_timeout):
                return await self._complete_with_retries(settings, verified, prompt, reasoning)
        except TimeoutError:
            raise OpenRouterError(
                504, "provider_timeout", "The AI service took too long to respond.",
                "Please try again in a moment or select another model.",
            ) from None

    async def _complete_with_retries(
        self, settings: openrouter_service.OpenRouterSettings, verified: openrouter_service.FreeModel,
        prompt: str, reasoning: bool | None,
    ) -> InferenceResult:
        last_error: OpenRouterError | None = None
        for attempt in range(settings.max_retries + 1):
            started = time.monotonic()
            try:
                self.quota.consume(
                    per_minute=settings.max_requests_per_minute,
                    per_day=settings.max_requests_per_day,
                )
                text, usage = await openrouter_service.openrouter_chat_completion(
                    verified.id, prompt, reasoning=reasoning,
                )
            except OpenRouterError as error:
                last_error = error
                logger.warning(
                    "openrouter_request_failed model=%s attempt=%d status=%s code=%s retryable=%s",
                    verified.id, attempt + 1, error.status_code,
                    _safe_error_code(error), error.retryable,
                )
                if not error.retryable or attempt >= settings.max_retries:
                    raise
                await asyncio.sleep(_retry_delay(attempt))
                continue
            latency_ms = int((time.monotonic() - started) * 1000)
            logger.info(
                "openrouter_request_completed model=%s attempt=%d status=200 latency_ms=%d "
                "prompt_tokens=%s completion_tokens=%s",
                verified.id, attempt + 1, latency_ms,
                usage.get("prompt_tokens", "-"), usage.get("completion_tokens", "-"),
            )
            return InferenceResult(
                text=text, model=verified.id, attempts=attempt + 1,
                latency_ms=latency_ms, usage=usage,
            )
        assert last_error is not None
        raise last_error

    async def stream_text(
        self,
        model: str | None,
        prompt: str,
        *,
        reasoning: bool | None = None,
    ) -> AsyncIterator[str]:
        settings, verified = await self._validate(model)
        last_error: OpenRouterError | None = None
        for attempt in range(settings.max_retries + 1):
            started = time.monotonic()
            yielded = False
            usage_out: dict[str, int | float] = {}
            try:
                self.quota.consume(
                    per_minute=settings.max_requests_per_minute,
                    per_day=settings.max_requests_per_day,
                )
                async for chunk in openrouter_service.stream_openrouter_chat(
                    verified.id, prompt, reasoning=reasoning, usage_out=usage_out,
                ):
                    yielded = True
                    yield chunk
            except OpenRouterError as error:
                last_error = error
                logger.warning(
                    "openrouter_stream_failed model=%s attempt=%d status=%s code=%s "
                    "retryable=%s emitted=%s",
                    verified.id, attempt + 1, error.status_code,
                    _safe_error_code(error), error.retryable, yielded,
                )
                if yielded or not error.retryable or attempt >= settings.max_retries:
                    raise
                await asyncio.sleep(_retry_delay(attempt))
                continue
            latency_ms = int((time.monotonic() - started) * 1000)
            logger.info(
                "openrouter_stream_completed model=%s attempt=%d status=200 latency_ms=%d "
                "prompt_tokens=%s completion_tokens=%s",
                verified.id, attempt + 1, latency_ms,
                usage_out.get("prompt_tokens", "-"),
                usage_out.get("completion_tokens", "-"),
            )
            return
        assert last_error is not None
        raise last_error


_gateway = InferenceGateway()


def get_gateway() -> InferenceGateway:
    return _gateway
