"""Bounded Gemini REST embedding batches; no implicit key lookup or source logging.

Request schema verified against Google's v1beta discovery revision 20261204.
cl100k context counts are not claimed to be Gemini token counts: autoTruncate
is explicitly false, so provider input rejection cannot silently lose evidence.
"""

import asyncio
import json
import math
import random
import re
import time

import httpx

from .contracts import ChunkEmbedding, QueryEmbedding


class GeminiEmbeddingAdapter:
    VERSION = "gemini-rest-768-l2-v1"
    MAX_RESPONSE_BYTES = 4 * 1024 * 1024

    def __init__(self, api_key, *, timeout_seconds=20, max_attempts=3, retry_delay=.5,
                 batch_size=16, concurrency=2, transport=None):
        if (not math.isfinite(timeout_seconds) or timeout_seconds <= 0
                or not math.isfinite(retry_delay) or retry_delay < 0
                or not 1 <= max_attempts <= 5 or not 1 <= batch_size <= 32
                or not 1 <= concurrency <= 8):
            raise ValueError("Invalid bounded embedding policy")
        self._key = api_key.strip() if api_key else None
        if self._key and any(not 32 < ord(char) < 127 for char in self._key):
            raise ValueError("Invalid embedding key configuration")
        self.timeout = timeout_seconds
        self.attempts = max_attempts
        self.delay = retry_delay
        self.batch_size = batch_size
        self._semaphore = asyncio.Semaphore(concurrency)
        self._transport = transport

    @staticmethod
    def _model(metadata):
        model = metadata.embedding_model
        model = model if model.startswith("models/") else "models/" + model
        if not re.fullmatch(r"models/[a-zA-Z0-9._-]{1,128}", model):
            raise ValueError("Invalid embedding model resource")
        return model

    @staticmethod
    def _request_body(model, text, task):
        return {
            "model": model, "content": {"parts": [{"text": text}]},
            "embedContentConfig": {
                "taskType": task, "outputDimensionality": 768, "autoTruncate": False,
            },
        }

    @staticmethod
    def _vector(item):
        values = item.get("values") if isinstance(item, dict) else None
        if (not isinstance(values, list) or len(values) != 768
                or any(type(value) not in (int, float) or not math.isfinite(value) for value in values)):
            raise ValueError("embedding_invalid_response")
        norm = math.hypot(*values)
        if not math.isfinite(norm) or norm == 0:
            raise ValueError("embedding_invalid_response")
        return tuple(value / norm for value in values)

    async def _post(self, model, method, body):
        if not self._key:
            return None, "embedding_unavailable"
        async with self._semaphore:
            deadline = time.monotonic() + self.timeout
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(self.timeout, connect=min(10, self.timeout)),
                follow_redirects=False, transport=self._transport,
            ) as client:
                for attempt in range(self.attempts):
                    remaining = deadline - time.monotonic()
                    if remaining <= 0:
                        return None, "embedding_timeout"
                    error = "embedding_unavailable"
                    try:
                        async with asyncio.timeout(remaining):
                            async with client.stream(
                                "POST",
                                f"https://generativelanguage.googleapis.com/v1beta/{model}:{method}",
                                headers={"x-goog-api-key": self._key}, json=body,
                            ) as response:
                                if response.status_code == 200:
                                    content = bytearray()
                                    async for part in response.aiter_bytes():
                                        content.extend(part)
                                        if len(content) > self.MAX_RESPONSE_BYTES:
                                            return None, "embedding_invalid_response"
                                    try:
                                        payload = json.loads(content)
                                    except (ValueError, UnicodeError):
                                        return None, "embedding_invalid_response"
                                    return payload, None
                                if response.status_code not in (408, 429) and response.status_code < 500:
                                    return None, "embedding_configuration"
                    except (TimeoutError, httpx.TimeoutException):
                        error = "embedding_timeout"
                    except httpx.TransportError:
                        error = "embedding_unavailable"
                    if attempt + 1 == self.attempts:
                        return None, error
                    delay = self.delay * 2 ** attempt * random.uniform(.75, 1.25)
                    await asyncio.sleep(min(delay, max(0, deadline - time.monotonic())))
        return None, "embedding_unavailable"

    async def embed_chunks(self, children, metadata):
        model = self._model(metadata)
        if any(chunk.kind != "child" or chunk.source != metadata.source for chunk in children):
            raise ValueError("Embedding children must belong to the requested version")

        async def batch(chunks):
            body = {"requests": [
                self._request_body(model, chunk.retrieval_text, "RETRIEVAL_DOCUMENT")
                for chunk in chunks
            ]}
            payload, error = await self._post(model, "batchEmbedContents", body)
            items = payload.get("embeddings") if isinstance(payload, dict) else None
            if error is None and (not isinstance(items, list) or len(items) != len(chunks)):
                error = "embedding_invalid_response"
            outcomes = []
            for index, chunk in enumerate(chunks):
                vector, item_error = None, error
                if item_error is None:
                    try:
                        vector = self._vector(items[index])
                    except ValueError:
                        item_error = "embedding_invalid_response"
                outcomes.append(ChunkEmbedding(
                    chunk_id=chunk.chunk_id, model_id=metadata.embedding_model,
                    revision=metadata.embedding_revision, vector=vector, error_code=item_error,
                ))
            return tuple(outcomes)

        # shortcut: durable retries resend this version's children; reuse stored successes if measured cost warrants it.
        batches = await asyncio.gather(*(batch(children[start:start + self.batch_size])
                                        for start in range(0, len(children), self.batch_size)))
        return tuple(outcome for batch_outcomes in batches for outcome in batch_outcomes)

    async def embed_query(self, query, metadata):
        model = self._model(metadata)
        payload, error = await self._post(
            model, "embedContent", self._request_body(model, query, "RETRIEVAL_QUERY"),
        )
        if error:
            return None
        try:
            vector = self._vector(payload.get("embedding") if isinstance(payload, dict) else None)
        except ValueError:
            return None
        return QueryEmbedding(model_id=metadata.embedding_model, revision=metadata.embedding_revision,
                              vector=vector)
