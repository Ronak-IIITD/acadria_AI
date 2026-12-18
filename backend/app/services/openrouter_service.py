"""Text-only completions for explicitly selected, zero-priced OpenRouter models."""

import os

import httpx


OPENROUTER_MODELS = (
    "nvidia/nemotron-3.5-lightning:free",
    "google/gemma-4-31b-it:free",
)


ANSWER_GUIDANCE = (
    "Answer the student's exact request first. Match their language, requested format, "
    "length and number of items. Address each part. For a comparison, contrast the items "
    "on the same criteria. For a calculation, give the result and any requested working. "
    "Do not substitute a summary for a specific answer. Use only the supplied evidence. "
    "If part is unsupported, identify exactly what is missing. If the question is ambiguous, "
    "ask one focused clarification."
)


class OpenRouterError(Exception):
    def __init__(
        self, status_code: int, error: str, message: str, suggestion: str,
        retry_after: int | None = None,
    ):
        self.status_code = status_code
        self.detail = {
            "error": error,
            "message": message,
            "suggestion": suggestion,
        }
        if retry_after is not None:
            self.detail["retry_after"] = retry_after
        super().__init__(message)


def _provider_error(status: int) -> OpenRouterError:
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
            "Please try again later or select another model.", retry_after=30,
        )
    return OpenRouterError(
        502, "provider_error", "The AI service could not provide a valid text response.",
        "Please try again or select another model.",
    )


def _assistant_text(payload: object) -> str:
    if not isinstance(payload, dict):
        raise _provider_error(0)
    if payload.get("error") is not None:
        error = payload["error"]
        code = error.get("code") if isinstance(error, dict) else None
        raise _provider_error(code if isinstance(code, int) else 0)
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
    return content.strip()


async def generate_openrouter_answer(
    model: str, prompt: str, *, reasoning: bool | None = None,
) -> str:
    if model not in OPENROUTER_MODELS:
        raise OpenRouterError(
            400, "unsupported_model", "The selected model is not supported.",
            "Please select a supported model.",
        )
    api_key = os.getenv("OPENROUTER_API_KEY", "").strip()
    if not api_key or api_key.startswith("YOUR_") or not all(32 < ord(char) < 127 for char in api_key):
        raise _provider_error(401)

    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(60.0, connect=10.0), follow_redirects=False,
        ) as client:
            response = await client.post(
                "https://openrouter.ai/api/v1/chat/completions",
                headers={"Authorization": f"Bearer {api_key}"},
                json={
                    "model": model,
                    "messages": [{"role": "user", "content": prompt}],
                    "max_tokens": 2048,
                    "stream": False,
                    **({"reasoning": {"enabled": reasoning}} if reasoning is not None else {}),
                    "provider": {
                        "allow_fallbacks": False,
                        "max_price": {"prompt": 0, "completion": 0, "request": 0},
                    },
                },
            )
    except httpx.TimeoutException:
        raise _provider_error(504) from None
    except httpx.HTTPError:
        raise _provider_error(0) from None

    if not response.is_success:
        raise _provider_error(response.status_code)
    try:
        payload = response.json()
    except (ValueError, UnicodeError):
        raise _provider_error(0) from None
    return _assistant_text(payload)
