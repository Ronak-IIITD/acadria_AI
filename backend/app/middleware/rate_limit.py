"""Process-local quotas. Multi-worker hosts should also enforce gateway limits."""
from collections import deque
import math
import os
from time import monotonic

from fastapi import Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.datastructures import Headers
from starlette.formparsers import MultiPartException
from starlette.types import ASGIApp, Receive, Scope, Send

from app.config import MAX_FILE_SIZE_MB
from app.middleware.auth import get_current_user

MAX_UPLOAD_BATCH_MB = int(os.getenv("MAX_UPLOAD_BATCH_MB", str(max(50, MAX_FILE_SIZE_MB))))
MAX_UPLOAD_BATCH_BYTES = MAX_UPLOAD_BATCH_MB * 1024 * 1024
MAX_UPLOAD_BODY_BYTES = MAX_UPLOAD_BATCH_BYTES + 1024 * 1024  # multipart envelope
ACCOUNT_LIMITS = {"upload": 10, "chat": 20, "study": 20, "studio": 20, "library": 90}


class RequestWindows:
    """Sliding windows with periodic cleanup, confined to one ASGI worker."""

    def __init__(self):
        self.events = {}
        self.next_cleanup = 0

    def retry_after(self, key, limit: int) -> int:
        now = monotonic()
        cutoff = now - 60
        if now >= self.next_cleanup:
            self.events = {k: q for k, q in self.events.items() if q and q[-1] > cutoff}
            self.next_cleanup = now + 60
        queue = self.events.setdefault(key, deque())
        while queue and queue[0] <= cutoff:
            queue.popleft()
        if len(queue) >= limit:
            return max(1, math.ceil(queue[0] - cutoff))
        queue.append(now)
        return 0


def _quota_error(wait: int) -> dict:
    return {
        "error": "rate_limit_exceeded",
        "message": "Too many requests.",
        "suggestion": f"Try again in {wait} seconds.",
        "retry_after": wait,
    }


async def enforce_account_limit(request: Request, user: dict = Depends(get_current_user)):
    """Run after authentication so users sharing a campus IP have distinct quotas."""
    group = request.url.path.removeprefix("/api/").split("/")[0]
    if group == "studio" and (request.method == "GET" or request.url.path.endswith(("/cancel", "/save"))):
        group = "library"
    if request.method != "POST" and group != "library":
        return
    if group not in ACCOUNT_LIMITS:
        return
    if not hasattr(request.app.state, "account_windows"):
        request.app.state.account_windows = RequestWindows()
    wait = request.app.state.account_windows.retry_after((user["uid"], group), ACCOUNT_LIMITS[group])
    if wait:
        raise HTTPException(429, detail=_quota_error(wait), headers={"Retry-After": str(wait)})


class RateLimitMiddleware:
    """Apply a coarse IP ceiling and bound multipart parsing before route execution."""

    def __init__(self, app: ASGIApp):
        self.app = app
        self.windows = RequestWindows()

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if (scope["type"] != "http" or scope["method"] == "OPTIONS"
                or scope["path"] in {"/", "/api/health", "/api/ready"}):
            return await self.app(scope, receive, send)

        peer = scope.get("client")
        wait = self.windows.retry_after(peer[0] if peer else "unknown", 600)
        if wait:
            response = JSONResponse({"detail": _quota_error(wait)}, status_code=429,
                                    headers={"Retry-After": str(wait)})
            return await response(scope, receive, send)

        if scope["method"] != "POST" or scope["path"].rstrip("/") != "/api/upload":
            return await self.app(scope, receive, send)

        length = Headers(scope=scope).get("content-length")
        message = f"Upload exceeds the {MAX_UPLOAD_BATCH_MB} MB batch limit. Choose fewer files."
        if length is not None and (not length.isdecimal() or len(length) > 18 or int(length) > MAX_UPLOAD_BODY_BYTES):
            return await JSONResponse({"detail": message}, status_code=413)(scope, receive, send)

        received = 0

        async def bounded_receive():
            nonlocal received
            event = await receive()
            received += len(event.get("body", b""))
            if received > MAX_UPLOAD_BODY_BYTES:
                # Starlette closes temporary files when multipart parsing aborts.
                raise MultiPartException(message)
            return event

        await self.app(scope, bounded_receive, send)
