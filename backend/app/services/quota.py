"""Process-local AI quotas.

User limits are per authenticated account. Provider limits protect the shared
free OpenRouter allowance. Multi-worker deployments still need shared limits at
the provider or edge.
"""

from __future__ import annotations

from collections import deque
from datetime import datetime, timedelta, timezone
import math
import threading
import time
from typing import Callable

from app.services.openrouter_service import OpenRouterError


def _seconds_until_utc_day_end(now: datetime | None = None) -> int:
    current = now or datetime.now(timezone.utc)
    tomorrow = current.date() + timedelta(days=1)
    end = datetime(tomorrow.year, tomorrow.month, tomorrow.day, tzinfo=timezone.utc)
    return max(1, math.ceil((end - current).total_seconds()))


class ProviderQuota:
    """Sliding per-minute window and UTC-day request count."""

    def __init__(
        self,
        monotonic: Callable[[], float] = time.monotonic,
        utcnow: Callable[[], datetime] | None = None,
    ):
        self._monotonic = monotonic
        self._utcnow = utcnow or (lambda: datetime.now(timezone.utc))
        self._lock = threading.Lock()
        self._minute: deque[float] = deque()
        self._day = self._utcnow().date().isoformat()
        self._day_count = 0

    def reset(self) -> None:
        with self._lock:
            self._minute.clear()
            self._day = self._utcnow().date().isoformat()
            self._day_count = 0

    def consume(self, *, per_minute: int, per_day: int) -> None:
        now_dt = self._utcnow()
        now = self._monotonic()
        with self._lock:
            today = now_dt.date().isoformat()
            if today != self._day:
                self._day = today
                self._day_count = 0
            if per_day <= 0 or self._day_count >= per_day:
                wait = _seconds_until_utc_day_end(now_dt)
                raise OpenRouterError(
                    429,
                    "daily_limit_exceeded",
                    "The AI service daily request limit was reached.",
                    "Please try again tomorrow (UTC).",
                    retry_after=wait,
                    reason="provider_requests_per_day",
                )
            cutoff = now - 60
            while self._minute and self._minute[0] <= cutoff:
                self._minute.popleft()
            if per_minute <= 0 or len(self._minute) >= per_minute:
                wait = min(60, math.ceil(self._minute[0] + 60 - now)) if self._minute else 60
                wait = max(1, wait)
                raise OpenRouterError(
                    429,
                    "rate_limit_exceeded",
                    "The AI service request limit was reached.",
                    f"Please try again in {wait} seconds.",
                    retry_after=wait,
                    reason="provider_requests_per_minute",
                )
            self._minute.append(now)
            self._day_count += 1


class UserDailyQuota:
    """Per-account chat message counter that resets each UTC day."""

    def __init__(self, utcnow: Callable[[], datetime] | None = None):
        self._utcnow = utcnow or (lambda: datetime.now(timezone.utc))
        self._lock = threading.Lock()
        self._day = self._utcnow().date().isoformat()
        self._remaining: dict[str, int] = {}

    def remaining(self, user_id: str) -> int | None:
        today = self._utcnow().date().isoformat()
        with self._lock:
            if today != self._day:
                return None
            return self._remaining.get(user_id)

    def consume(self, user_id: str, limit: int) -> int:
        now = self._utcnow()
        today = now.date().isoformat()
        with self._lock:
            if today != self._day:
                self._day = today
                self._remaining = {}
            used = self._remaining.get(user_id, 0)
            if limit <= 0 or used >= limit:
                wait = _seconds_until_utc_day_end(now)
                raise OpenRouterError(
                    429,
                    "user_daily_limit_exceeded",
                    "You reached today's AI message limit.",
                    "Try again tomorrow (UTC) or use study tools with your documents.",
                    retry_after=wait,
                    reason="user_daily_message_limit",
                )
            self._remaining[user_id] = used + 1
            return limit - used - 1


_provider_quota = ProviderQuota()


def get_provider_quota() -> ProviderQuota:
    return _provider_quota


def reset_quotas() -> None:
    _provider_quota.reset()
