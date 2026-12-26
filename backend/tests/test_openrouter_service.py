"""Free-only OpenRouter registry, transport, and gateway contract tests."""
import asyncio
from datetime import datetime, timezone
import json
import logging

import httpx
import pytest

from app.services import inference_gateway
from app.services import openrouter_service as service
from app.services.inference_gateway import InferenceGateway
from app.services.quota import ProviderQuota, UserDailyQuota

PRIVATE = "private-provider-detail-or-secret"
MODELS = (
    "nvidia/nemotron-3.5-lightning:free",
    "google/gemma-4-31b-it:free",
)


def free_entry(model_id="test/model:free", **overrides):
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


def catalog_for(*ids):
    return [free_entry(model_id) for model_id in ids]


@pytest.fixture(autouse=True)
def server_env(monkeypatch):
    for name in (
        "OPENROUTER_BASE_URL", "OPENROUTER_DEFAULT_MODEL", "OPENROUTER_FREE_MODELS_ONLY",
        "OPENROUTER_MODEL_CACHE_TTL_SECONDS", "OPENROUTER_MAX_REQUESTS_PER_MINUTE",
        "OPENROUTER_MAX_REQUESTS_PER_DAY", "OPENROUTER_REQUEST_TIMEOUT_SECONDS",
        "OPENROUTER_MAX_OUTPUT_TOKENS", "AI_USER_DAILY_MESSAGE_LIMIT", "AI_MAX_RETRIES",
        "STUDY_OPENROUTER_MODEL",
    ):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-server-key")


@pytest.fixture
def mock_http(monkeypatch):
    original = httpx.AsyncClient
    requests = []
    options = []

    def install(handler):
        def respond(request):
            requests.append(request)
            return handler(request)

        def client(**kwargs):
            options.append(kwargs)
            return original(transport=httpx.MockTransport(respond), **kwargs)

        monkeypatch.setattr(service.httpx, "AsyncClient", client)
        return requests, options

    return install


def completion(content=" Answer ", **message):
    return {"choices": [{"message": {"role": "assistant", "content": content, **message}}]}


def assert_error(call, status, code):
    with pytest.raises(service.OpenRouterError) as caught:
        call()
    error = caught.value
    assert error.status_code == status
    assert error.detail["error"] == code
    assert error.detail["message"]
    assert error.detail["suggestion"]
    assert PRIVATE not in str(error)
    assert PRIVATE not in json.dumps(error.detail)
    assert "_retryable" not in error.detail
    assert error.__cause__ is None
    return error


# --- Registry verification -------------------------------------------------

def test_catalog_verifies_strict_zero_price_text_chat_models():
    relative = free_entry("openrouter/free", name="Auto")
    absolute = free_entry(
        "vendor/model:free",
        pricing={"prompt": "0", "completion": "0.000", "request": "0"},
        architecture={
            "modality": "text+image->text",
            "input_modalities": ["text", "image"],
            "output_modalities": ["text"],
        },
        endpoints=["https://openrouter.ai/api/v1/chat/completions"],
    )
    assert service.free_model_from_catalog_entry(relative).id == "openrouter/free"
    assert service.free_model_from_catalog_entry(absolute).input_modalities == ("text", "image")
    assert service.free_model_from_catalog_entry(free_entry("z-ai/glm-5.3:free")).id == "z-ai/glm-5.3:free"
    assert service.free_model_from_catalog_entry(free_entry("openrouter/free", name="Free Models Router")).name == "Auto · Free Models Router"


@pytest.mark.parametrize("mutate", [
    lambda e: e.update(pricing=None),
    lambda e: e.update(pricing={"prompt": "0"}),
    lambda e: e.update(pricing={"completion": "0"}),
    lambda e: e.update(pricing={"prompt": "0.000001", "completion": "0"}),
    lambda e: e.update(pricing={"prompt": "0", "completion": "1"}),
    lambda e: e.update(pricing={"prompt": "0", "completion": "0", "request": "0.1"}),
    lambda e: e.update(pricing={"prompt": "0", "completion": "0", "image": None}),
    lambda e: e.update(pricing={"prompt": True, "completion": "0"}),
    lambda e: e.update(pricing={"prompt": "0", "completion": "-0.01"}),
    lambda e: e.update(pricing={"prompt": "free", "completion": "0"}),
    lambda e: e.update(architecture=None),
    lambda e: e.update(architecture={"input_modalities": ["text"], "output_modalities": ["text"]}),
    lambda e: e.update(architecture={"input_modalities": ["text"], "output_modalities": []}),
    lambda e: e.update(architecture={"input_modalities": ["text"], "output_modalities": ["decisions"]}),
    lambda e: e.update(architecture={"input_modalities": ["text"], "output_modalities": ["image"]}),
    lambda e: e.update(architecture={"input_modalities": ["text"], "output_modalities": ["text", "image"]}),
    lambda e: e.update(architecture={"input_modalities": ["image"], "output_modalities": ["text"]}),
    lambda e: e.update(architecture={"input_modalities": "text", "output_modalities": ["text"]}),
    lambda e: e.update(endpoints=None),
    lambda e: e.update(endpoints=[]),
    lambda e: e.update(endpoints=["/api/v1/decisions"]),
    lambda e: e.update(endpoints=["/api/v1/completions"]),
    lambda e: e.update(endpoints=[12]),
    lambda e: e.update(endpoints=["http://[broken"]),
    lambda e: e.update(context_length=True),
    lambda e: e.update(context_length=0),
    lambda e: e.update(context_length="1000"),
    lambda e: e.update(supported_parameters="tools"),
    lambda e: e.update(supported_parameters=[1]),
])
def test_catalog_rejects_paid_missing_or_non_chat_models(mutate):
    entry = free_entry("candidate/model:free")
    mutate(entry)
    assert service.free_model_from_catalog_entry(entry) is None


def test_catalog_rejects_non_dict_paid_and_specialized_ids():
    assert service.free_model_from_catalog_entry(None) is None
    assert service.free_model_from_catalog_entry([]) is None
    assert service.free_model_from_catalog_entry(free_entry("vendor/paid-model")) is None
    assert service.free_model_from_catalog_entry(
        free_entry("perplexity/pplx-decider-v1.3:free")
    ) is None


@pytest.mark.parametrize("model", ["", "  ", None, 5, "vendor/model", "vendor/model:free:extra",
                                   ":free", "/vendor:free", "vendor/:free", "vendor/model:free\n",
                                   "vendor model:free", "x" * 201 + ":free"])
def test_validate_free_model_id_rejects_unverified_shapes(model):
    with pytest.raises(service.OpenRouterError) as caught:
        service.validate_free_model_id(model)
    assert caught.value.status_code == 422
    assert caught.value.detail["error"] == "unsupported_model"


@pytest.mark.parametrize("model", [
    "perplexity/pplx-decider-v1.3:free",
    "perplexity/pplx-decider-flash-v1.3:free",
])
def test_decisions_only_models_are_rejected_as_non_chat_without_network(model, mock_http):
    requests, _ = mock_http(lambda request: httpx.Response(500))
    with pytest.raises(service.OpenRouterError) as caught:
        service.validate_free_model_id(model)
    assert caught.value.status_code == 422
    assert caught.value.detail["error"] == "model_not_for_chat"
    assert "Decisions API" in caught.value.detail["suggestion"]
    assert requests == []


def test_validate_accepts_auto_and_any_free_shape():
    assert service.validate_free_model_id("openrouter/free") == "openrouter/free"
    assert service.validate_free_model_id("vendor/model:free") == "vendor/model:free"
    assert service.validate_free_model_id("  vendor/model:free  ") == "vendor/model:free"


def test_registry_validates_dynamic_free_models_from_catalog(free_catalog):
    async def run():
        registry = service.get_registry()
        verified = await registry.validate_chat_model("z-ai/glm-5.3:free")
        assert verified.id == "z-ai/glm-5.3:free"
        assert verified.curated is False
        curated = await registry.curated_models()
        assert [item.id for item in curated] == [
            model_id for model_id in service.CURATED_MODEL_IDS
            if model_id in {entry.id for entry in curated}
        ]
        assert [item.id for item in curated] == list(service.CURATED_MODEL_IDS)
        assert all(item.curated for item in curated)

        for model, code in [
            ("unlisted/model:free", "unsupported_model"),
            ("paid/model:free", "unsupported_model"),
            ("decisions/model:free", "model_not_for_chat"),
            ("missing-price/model:free", "unsupported_model"),
            ("nonchat-endpoint/model:free", "unsupported_model"),
        ]:
            with pytest.raises(service.OpenRouterError) as caught:
                await registry.validate_chat_model(model)
            assert caught.value.status_code == 422
            assert caught.value.detail["error"] == code

    asyncio.run(run())


def test_registry_caches_catalog_and_revalidates_after_ttl(monkeypatch, mock_http):
    now = [100.0]
    monkeypatch.setattr(service, "_monotonic", lambda: now[0])
    calls = []
    entries = catalog_for("openrouter/free")

    def handler(request):
        calls.append(request)
        return httpx.Response(200, json={"data": entries})

    requests, _ = mock_http(handler)
    registry = service.ModelRegistry()

    async def run():
        assert [m.id for m in await registry.list_models()] == ["openrouter/free"]
        assert len(requests) == 1
        now[0] += 899
        await registry.list_models()
        assert len(requests) == 1
        now[0] += 2
        entries.append(free_entry("new/model:free"))
        assert {m.id for m in await registry.list_models()} == {"openrouter/free", "new/model:free"}
        assert len(requests) == 2
        assert requests[0].url.path == "/api/v1/models"

        # Expired cache must fail closed instead of serving stale eligibility.
        now[0] += 901
        entries.clear()
        fail_requests, _ = mock_http(
            lambda request: httpx.Response(503, json={"error": PRIVATE})
        )
        with pytest.raises(service.OpenRouterError) as caught:
            await registry.list_models()
        assert caught.value.status_code == 503
        assert caught.value.detail["error"] == "model_catalog_unavailable"
        assert PRIVATE not in json.dumps(caught.value.detail)
        assert len(fail_requests) == 3  # two successful fetches plus this failed one
        with pytest.raises(service.OpenRouterError):
            await registry.validate_chat_model("openrouter/free")

    asyncio.run(run())


@pytest.mark.parametrize("failure, status, code", [
    (httpx.Response(401, json={"error": PRIVATE}), 503, "provider_configuration"),
    (httpx.Response(403, json={"error": PRIVATE}), 503, "provider_configuration"),
    (httpx.Response(500, text=PRIVATE), 503, "model_catalog_unavailable"),
    (httpx.Response(429, text=PRIVATE, headers={"retry-after": "17"}), 429, "model_catalog_unavailable"),
    (httpx.Response(200, content=b"not json"), 503, "model_catalog_unavailable"),
    (httpx.Response(200, json={"data": None}), 503, "model_catalog_unavailable"),
    (httpx.ReadTimeout(PRIVATE), 504, "provider_timeout"),
    (httpx.ConnectError(PRIVATE), 503, "model_catalog_unavailable"),
])
def test_catalog_failures_fail_closed_without_leaking_provider_text(failure, status, code, mock_http, caplog):
    def handler(request):
        if isinstance(failure, Exception):
            raise failure
        return failure

    mock_http(handler)
    registry = service.ModelRegistry()
    with pytest.raises(service.OpenRouterError) as caught:
        asyncio.run(registry.list_models())
    error = caught.value
    assert error.status_code == status
    assert error.detail["error"] == code
    assert PRIVATE not in json.dumps(error.detail)
    assert PRIVATE not in caplog.text
    assert error.__cause__ is None
    if status == 429:
        assert error.detail["retry_after"] == 17
        assert error.retryable is True


# --- Gateway configuration and transport -----------------------------------

@pytest.mark.parametrize("name, value", [
    ("OPENROUTER_API_KEY", ""),
    ("OPENROUTER_API_KEY", "   "),
    ("OPENROUTER_API_KEY", "YOUR_OPENROUTER_API_KEY_HERE"),
    ("OPENROUTER_API_KEY", "bad\nkey"),
    ("OPENROUTER_API_KEY", "badé-key"),
    ("OPENROUTER_FREE_MODELS_ONLY", "false"),
    ("OPENROUTER_BASE_URL", "http://openrouter.ai/api/v1"),
    ("OPENROUTER_BASE_URL", "https://user:pass@openrouter.ai/api/v1"),
    ("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1?x=1"),
    ("OPENROUTER_REQUEST_TIMEOUT_SECONDS", "0"),
    ("OPENROUTER_MAX_OUTPUT_TOKENS", "0"),
    ("OPENROUTER_MAX_OUTPUT_TOKENS", "not-a-number"),
    ("OPENROUTER_MAX_REQUESTS_PER_MINUTE", "abc"),
    ("OPENROUTER_MODEL_CACHE_TTL_SECONDS", "-1"),
    ("AI_MAX_RETRIES", "-1"),
    ("AI_USER_DAILY_MESSAGE_LIMIT", "-1"),
])
def test_invalid_configuration_fails_before_any_network(name, value, monkeypatch, mock_http):
    requests, _ = mock_http(lambda request: httpx.Response(500))
    monkeypatch.setenv(name, value)
    with pytest.raises(service.OpenRouterError) as caught:
        asyncio.run(inference_gateway.get_gateway().complete_text("openrouter/free", "Prompt"))
    assert caught.value.status_code == 503
    assert caught.value.detail["error"] == "provider_configuration"
    assert requests == []


def test_localhost_http_base_url_is_allowed_and_normalized(monkeypatch, mock_http):
    monkeypatch.setenv("OPENROUTER_BASE_URL", "http://127.0.0.1:9000/api/v1/")
    seen = []

    def handler(request):
        seen.append((request.method, request.url.path))
        if request.method == "GET":
            return httpx.Response(200, json={"data": catalog_for("openrouter/free")})
        return httpx.Response(200, json=completion())

    mock_http(handler)
    result = asyncio.run(inference_gateway.get_gateway().complete_text("openrouter/free", "Prompt"))
    assert result.text == "Answer"
    assert seen == [("GET", "/api/v1/models"), ("POST", "/api/v1/chat/completions")]


def test_gateway_default_model_request_shape_and_metadata(monkeypatch, free_catalog, mock_http):
    monkeypatch.setenv("OPENROUTER_MAX_OUTPUT_TOKENS", "512")
    monkeypatch.setenv("OPENROUTER_REQUEST_TIMEOUT_SECONDS", "12")
    body = {
        **completion([
            {"type": "text", "text": " Hello "},
            {"type": "reasoning", "text": PRIVATE},
            {"type": "text", "text": "world "},
        ], reasoning=PRIVATE, tool_calls=[{"function": {"arguments": PRIVATE}}]),
        "usage": {"prompt_tokens": 12, "completion_tokens": 4, "total_tokens": 16, "cost": "0"},
    }

    def handler(request):
        if request.method == "GET":
            pytest.fail("seeded registry must not refetch")
        return httpx.Response(200, json=body)

    requests, options = mock_http(handler)
    result = asyncio.run(inference_gateway.get_gateway().complete_text(None, "Grounded prompt"))
    assert result.text == "Hello\nworld"
    assert result.model == service.DEFAULT_MODEL
    assert result.attempts == 1
    assert result.metadata["usage"]["total_tokens"] == 16
    assert result.metadata["usage"]["cost"] == 0
    assert len(requests) == 1
    request = requests[0]
    assert request.method == "POST"
    assert str(request.url) == "https://openrouter.ai/api/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer test-server-key"
    assert request.headers["x-title"] == "Acadira AI"
    assert json.loads(request.content) == {
        "model": service.DEFAULT_MODEL,
        "messages": [{"role": "user", "content": "Grounded prompt"}],
        "max_tokens": 512,
        "stream": False,
        "provider": {
            "allow_fallbacks": False,
            "data_collection": "deny",
            "max_price": {"prompt": 0, "completion": 0, "request": 0},
        },
    }
    assert options[0]["follow_redirects"] is False
    timeout = options[0]["timeout"]
    assert 0 < timeout.connect <= 10
    assert timeout.read == 12


def test_gateway_respects_default_model_env_and_reasoning(monkeypatch, free_catalog, mock_http):
    monkeypatch.setenv("OPENROUTER_DEFAULT_MODEL", "~z-ai/glm-latest:free")
    requests, _ = mock_http(lambda request: httpx.Response(200, json=completion()))
    result = asyncio.run(inference_gateway.get_gateway().complete_text(None, "Prompt", reasoning=False))
    assert result.model == "~z-ai/glm-latest:free"
    assert json.loads(requests[-1].content)["reasoning"] == {"enabled": False}
    asyncio.run(inference_gateway.get_gateway().complete_text(service.DEFAULT_MODEL, "Prompt", reasoning=True))
    assert json.loads(requests[-1].content)["reasoning"] == {"enabled": True}


def test_gateway_reads_server_key_at_call_time(free_catalog, monkeypatch, mock_http):
    requests, _ = mock_http(lambda request: httpx.Response(200, json=completion()))
    asyncio.run(inference_gateway.get_gateway().complete_text("openrouter/free", "Prompt"))
    monkeypatch.setenv("OPENROUTER_API_KEY", "replacement-test-key")
    asyncio.run(inference_gateway.get_gateway().complete_text("openrouter/free", "Prompt"))
    assert requests[0].headers["authorization"] == "Bearer test-server-key"
    assert requests[1].headers["authorization"] == "Bearer replacement-test-key"


class RecordingQuota:
    def __init__(self):
        self.calls = []

    def consume(self, *, per_minute, per_day):
        self.calls.append((per_minute, per_day))


def test_gateway_retries_transient_errors_once_and_uses_quota_per_attempt(
    monkeypatch, free_catalog, mock_http,
):
    monkeypatch.setattr(inference_gateway, "_retry_delay", lambda attempt: 0)
    responses = [
        httpx.Response(503, json={"error": {"message": PRIVATE}}),
        httpx.Response(200, json=completion()),
    ]
    requests, _ = mock_http(lambda request: responses.pop(0))
    quota = RecordingQuota()
    gateway = InferenceGateway(quota)
    result = asyncio.run(gateway.complete_text("nvidia/nemotron-3.5-lightning:free", "Prompt"))
    assert result.text == "Answer" and result.attempts == 2
    assert len(requests) == 2
    assert [json.loads(r.content)["model"] for r in requests] == ["nvidia/nemotron-3.5-lightning:free"] * 2
    assert len(quota.calls) == 2
    assert all(call == (20, 50) for call in quota.calls)
    body = json.loads(requests[0].content)
    assert body["provider"] == {
        "allow_fallbacks": False,
        "data_collection": "deny",
        "max_price": {"prompt": 0, "completion": 0, "request": 0},
    }


def test_gateway_stops_after_configured_retries(monkeypatch, free_catalog, mock_http):
    monkeypatch.setattr(inference_gateway, "_retry_delay", lambda attempt: 0)
    monkeypatch.setenv("AI_MAX_RETRIES", "2")
    requests, _ = mock_http(lambda request: httpx.Response(429, text=PRIVATE, headers={"retry-after": "9"}))
    quota = RecordingQuota()
    gateway = InferenceGateway(quota)
    with pytest.raises(service.OpenRouterError) as caught:
        asyncio.run(gateway.complete_text("openrouter/free", "Prompt"))
    assert caught.value.status_code == 429
    assert caught.value.detail["error"] == "model_overload"
    assert caught.value.detail["retry_after"] == 9
    assert len(requests) == 3 and len(quota.calls) == 3


def test_gateway_deadline_includes_backoff_and_cancels_stalled_completion(monkeypatch, free_catalog):
    monkeypatch.setenv("OPENROUTER_REQUEST_TIMEOUT_SECONDS", "1")
    monkeypatch.setattr(inference_gateway, "_retry_delay", lambda attempt: 0.6)
    quota = RecordingQuota()

    async def slow_completion(*args, **kwargs):
        if len(quota.calls) == 1:
            raise service.OpenRouterError(503, "model_overload", "Busy", "Retry", retryable=True)
        await asyncio.sleep(0.7)
        return "Late answer", {}

    monkeypatch.setattr(service, "openrouter_chat_completion", slow_completion)
    error = assert_error(
        lambda: asyncio.run(InferenceGateway(quota).complete_text("openrouter/free", "Prompt")),
        504, "provider_timeout",
    )
    assert not error.retryable
    assert len(quota.calls) == 2


def test_gateway_does_not_retry_non_retryable_or_configuration_errors(
    monkeypatch, free_catalog, mock_http,
):
    monkeypatch.setattr(inference_gateway, "_retry_delay", lambda attempt: 0)
    requests, _ = mock_http(lambda request: httpx.Response(400, json={"error": {"message": PRIVATE}}))
    gateway = InferenceGateway(RecordingQuota())
    with pytest.raises(service.OpenRouterError) as caught:
        asyncio.run(gateway.complete_text("openrouter/free", "Prompt"))
    assert caught.value.status_code == 502 and caught.value.detail["error"] == "provider_error"
    assert len(requests) == 1
    assert PRIVATE not in json.dumps(caught.value.detail)


def test_gateway_logs_metadata_only(free_catalog, mock_http, caplog):
    caplog.set_level(logging.INFO, logger="app.services.inference_gateway")
    mock_http(lambda request: httpx.Response(200, json=completion("private answer text")))
    asyncio.run(inference_gateway.get_gateway().complete_text("openrouter/free", "private student prompt"))
    assert "openrouter_request_completed" in caplog.text
    assert "model=openrouter/free" in caplog.text
    assert "private student prompt" not in caplog.text
    assert "private answer text" not in caplog.text
    assert "test-server-key" not in caplog.text


# --- Quotas ----------------------------------------------------------------

def test_provider_quota_minute_and_day_windows_reset():
    now = [0.0]
    current = [datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)]
    quota = ProviderQuota(monotonic=lambda: now[0], utcnow=lambda: current[0])
    for i in range(20):
        quota.consume(per_minute=20, per_day=50)
    with pytest.raises(service.OpenRouterError) as caught:
        quota.consume(per_minute=20, per_day=50)
    assert caught.value.status_code == 429
    assert caught.value.detail["error"] == "rate_limit_exceeded"
    assert caught.value.detail["reason"] == "provider_requests_per_minute"
    assert 1 <= caught.value.detail["retry_after"] <= 60
    now[0] += 60.1
    for i in range(30):
        quota.consume(per_minute=50, per_day=50)
    with pytest.raises(service.OpenRouterError) as caught:
        quota.consume(per_minute=20, per_day=50)
    assert caught.value.detail["error"] == "daily_limit_exceeded"
    assert caught.value.detail["reason"] == "provider_requests_per_day"
    assert 0 < caught.value.detail["retry_after"] <= 12 * 3600
    current[0] = datetime(2026, 1, 2, 0, 0, 1, tzinfo=timezone.utc)
    now[0] += 61
    quota.consume(per_minute=20, per_day=50)


def test_user_daily_quota_is_per_account_and_resets_utc():
    current = [datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)]
    quota = UserDailyQuota(utcnow=lambda: current[0])
    for remaining in (4, 3, 2, 1, 0):
        assert quota.consume("alice", 5) == remaining
    with pytest.raises(service.OpenRouterError) as caught:
        quota.consume("alice", 5)
    assert caught.value.status_code == 429
    assert caught.value.detail["error"] == "user_daily_limit_exceeded"
    assert caught.value.detail["reason"] == "user_daily_message_limit"
    assert quota.consume("bob", 5) == 4
    current[0] = datetime(2026, 1, 2, 0, 0, 1, tzinfo=timezone.utc)
    assert quota.consume("alice", 5) == 4


def test_gateway_enforces_provider_quota_before_http(monkeypatch, free_catalog, mock_http):
    now = [0.0]
    current = [datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)]
    quota = ProviderQuota(monotonic=lambda: now[0], utcnow=lambda: current[0])
    gateway = InferenceGateway(quota)
    monkeypatch.setenv("OPENROUTER_MAX_REQUESTS_PER_MINUTE", "1")
    monkeypatch.setenv("OPENROUTER_MAX_REQUESTS_PER_DAY", "2")
    requests, _ = mock_http(lambda request: httpx.Response(200, json=completion()))
    asyncio.run(gateway.complete_text("openrouter/free", "Prompt"))
    with pytest.raises(service.OpenRouterError) as caught:
        asyncio.run(gateway.complete_text("openrouter/free", "Prompt"))
    assert caught.value.detail["error"] == "rate_limit_exceeded"
    assert len(requests) == 1
    now[0] += 61
    asyncio.run(gateway.complete_text("openrouter/free", "Prompt"))
    with pytest.raises(service.OpenRouterError) as caught:
        asyncio.run(gateway.complete_text("openrouter/free", "Prompt"))
    assert caught.value.detail["error"] == "daily_limit_exceeded"
    assert len(requests) == 2
    current[0] = datetime(2026, 1, 2, 0, 0, 1, tzinfo=timezone.utc)
    now[0] += 61
    asyncio.run(gateway.complete_text("openrouter/free", "Prompt"))
    assert len(requests) == 3


# --- Transport response validation -----------------------------------------

def transport_generate(model=MODELS[0]):
    return asyncio.run(service.openrouter_chat_completion(model, "Grounded prompt", reasoning=None))


def test_transport_exact_request(monkeypatch, mock_http):
    monkeypatch.setenv("OPENROUTER_MAX_OUTPUT_TOKENS", "2048")
    requests, options = mock_http(lambda request: httpx.Response(200, json=completion()))
    assert transport_generate() == ("Answer", {})
    assert len(requests) == 1
    request = requests[0]
    assert str(request.url) == "https://openrouter.ai/api/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer test-server-key"
    assert json.loads(request.content) == {
        "model": MODELS[0],
        "messages": [{"role": "user", "content": "Grounded prompt"}],
        "max_tokens": 2048,
        "stream": False,
        "provider": {
            "allow_fallbacks": False,
            "data_collection": "deny",
            "max_price": {"prompt": 0, "completion": 0, "request": 0},
        },
    }
    assert options[0]["follow_redirects"] is False


@pytest.mark.parametrize("reasoning", [False, True])
def test_explicit_reasoning_setting_preserves_token_budget(reasoning, monkeypatch, free_catalog, mock_http):
    requests, _ = mock_http(lambda request: httpx.Response(200, json=completion()))
    assert asyncio.run(inference_gateway.get_gateway().complete_text(
        MODELS[0], "Grounded prompt", reasoning=reasoning,
    )).text == "Answer"
    body = json.loads(requests[-1].content)
    assert body["reasoning"] == {"enabled": reasoning}
    assert body["max_tokens"] == 2048
    assert body["provider"] == {
        "allow_fallbacks": False,
        "data_collection": "deny",
        "max_price": {"prompt": 0, "completion": 0, "request": 0},
    }


@pytest.mark.parametrize("status, expected, code", [
    (401, 503, "provider_configuration"),
    (402, 503, "provider_configuration"),
    (403, 503, "provider_configuration"),
    (404, 503, "model_unavailable"),
    (429, 429, "model_overload"),
    (500, 503, "model_overload"),
    (502, 503, "model_overload"),
    (503, 503, "model_overload"),
    (408, 504, "provider_timeout"),
    (504, 504, "provider_timeout"),
    (524, 504, "provider_timeout"),
    (529, 503, "model_overload"),
    (400, 502, "provider_error"),
    (302, 502, "provider_error"),
])
def test_neutral_http_errors(status, expected, code, mock_http, caplog):
    requests, _ = mock_http(lambda request: httpx.Response(
        status, json={"error": {"message": PRIVATE, "metadata": PRIVATE}},
        headers={"location": "https://other.invalid", "retry-after": PRIVATE},
    ))
    error = assert_error(transport_generate, expected, code)
    assert len(requests) == 1
    assert PRIVATE not in caplog.text
    assert error.detail.get("retry_after") is None


@pytest.mark.parametrize("status, code", [
    (401, "provider_configuration"),
    (404, "model_unavailable"),
    (429, "model_overload"),
    (503, "model_overload"),
    (504, "provider_timeout"),
    (524, "provider_timeout"),
    (529, "model_overload"),
])
def test_embedded_error_in_success_response(status, code, mock_http):
    mock_http(lambda request: httpx.Response(200, json={
        "error": {"code": status, "message": PRIVATE}, **completion(),
    }))
    expected = 429 if status == 429 else 504 if status in (504, 524) else 503
    assert_error(transport_generate, expected, code)


@pytest.mark.parametrize("payload", [
    None, [], {}, {"choices": None}, {"choices": []}, {"choices": [None]},
    {"choices": [{}]}, {"choices": [{"message": None}]},
    completion(None), completion(""), completion("  "), completion(123),
    completion("Answer", role="user"),
    completion([{"type": "reasoning", "text": PRIVATE}]),
    completion([{"type": "text", "text": 12}]),
    completion([PRIVATE]),
    {"error": {"code": PRIVATE}},
    {"error": PRIVATE},
])
def test_malformed_or_empty_response(payload, mock_http):
    mock_http(lambda request: httpx.Response(200, json=payload))
    assert_error(transport_generate, 502, "provider_error")


def test_malformed_json(mock_http):
    mock_http(lambda request: httpx.Response(200, content=b"not json"))
    assert_error(transport_generate, 502, "provider_error")


def test_extracts_text_parts_not_reasoning_or_tools(mock_http):
    mock_http(lambda request: httpx.Response(200, json=completion([
        {"type": "text", "text": " First "},
        {"type": "reasoning", "text": PRIVATE},
        {"type": "text", "text": "Second "},
    ], reasoning=PRIVATE, tool_calls=[{"function": {"arguments": PRIVATE}}])))
    assert transport_generate() == ("First\nSecond", {})


@pytest.mark.parametrize("error, status, code", [
    (httpx.ReadTimeout(PRIVATE), 504, "provider_timeout"),
    (httpx.ConnectTimeout(PRIVATE), 504, "provider_timeout"),
    (httpx.ConnectError(PRIVATE), 502, "provider_error"),
    (httpx.RemoteProtocolError(PRIVATE), 502, "provider_error"),
])
def test_transport_errors_are_sanitized(error, status, code, mock_http):
    requests, _ = mock_http(lambda request: (_ for _ in ()).throw(error))
    assert_error(transport_generate, status, code)
    assert len(requests) == 1


def test_truncated_completion_is_not_presented_as_finished(mock_http):
    payload = completion("Only half an answer")
    payload["choices"][0]["finish_reason"] = "length"
    mock_http(lambda request: httpx.Response(200, json=payload))
    assert_error(transport_generate, 502, "provider_error")


# --- Streaming transport and gateway ---------------------------------------

def sse(*events):
    lines = []
    for event in events:
        if isinstance(event, str):
            lines.append(f"data: {event}")
        else:
            lines.append("data: " + json.dumps(event))
        lines.append("")
    return ("\n".join(lines) + "\n").encode()


STREAM_SUCCESS = sse(
    {"choices": [{"delta": {"role": "assistant"}}]},
    {"choices": [{"delta": {"content": "Hel"}}]},
    {"choices": [{"delta": {"content": [{"type": "text", "text": "lo"}]}}]},
    {"choices": [{"delta": {"content": "!"}, "finish_reason": "stop"}]},
    {"choices": [], "usage": {"prompt_tokens": 3, "completion_tokens": 2, "total_tokens": 5}},
    "[DONE]",
)


def test_stream_transport_parses_deltas_usage_and_request(mock_http):
    requests, _ = mock_http(lambda request: httpx.Response(
        200, content=STREAM_SUCCESS, headers={"content-type": "text/event-stream"},
    ))

    async def run():
        usage = {}
        seen = []
        chunks = []
        async for chunk in service.stream_openrouter_chat(
            "openrouter/free", "Grounded prompt", reasoning=False,
            usage_out=usage, on_usage=seen.append,
        ):
            chunks.append(chunk)
        return chunks, usage, seen

    chunks, usage, seen = asyncio.run(run())
    assert chunks == ["Hel", "lo", "!"]
    assert usage == {"prompt_tokens": 3, "completion_tokens": 2, "total_tokens": 5}
    assert seen == [{"prompt_tokens": 3, "completion_tokens": 2, "total_tokens": 5}]
    body = json.loads(requests[0].content)
    assert body["model"] == "openrouter/free"
    assert body["stream"] is True
    assert body["stream_options"] == {"include_usage": True}
    assert body["reasoning"] == {"enabled": False}
    assert body["provider"] == {
        "allow_fallbacks": False,
        "data_collection": "deny",
        "max_price": {"prompt": 0, "completion": 0, "request": 0},
    }


@pytest.mark.parametrize("content, status, code", [
    (sse({"error": {"code": 503, "message": PRIVATE}}), 503, "model_overload"),
    (sse({"error": {"code": 401, "message": PRIVATE}}), 503, "provider_configuration"),
    (sse("[DONE]"), 502, "provider_error"),
    (b"data: not-json\n\n", 502, "provider_error"),
    (sse({"choices": [{"delta": {"content": "partial"}, "finish_reason": "length"}]}), 502, "provider_error"),
])
def test_stream_transport_errors_are_sanitized(content, status, code, mock_http):
    mock_http(lambda request: httpx.Response(200, content=content))

    async def run():
        chunks = []
        async for chunk in service.stream_openrouter_chat("openrouter/free", "Prompt"):
            chunks.append(chunk)
        return chunks

    with pytest.raises(service.OpenRouterError) as caught:
        asyncio.run(run())
    assert caught.value.status_code == status
    assert caught.value.detail["error"] == code
    assert PRIVATE not in json.dumps(caught.value.detail)


def test_stream_http_and_transport_errors(mock_http):
    mock_http(lambda request: httpx.Response(429, text=PRIVATE, headers={"retry-after": "5"}))

    async def run():
        async for _ in service.stream_openrouter_chat("openrouter/free", "Prompt"):
            pass

    with pytest.raises(service.OpenRouterError) as caught:
        asyncio.run(run())
    assert caught.value.status_code == 429
    assert caught.value.detail["error"] == "model_overload"
    assert caught.value.detail["retry_after"] == 5


def test_gateway_stream_retries_before_first_chunk(monkeypatch, free_catalog, mock_http):
    monkeypatch.setattr(inference_gateway, "_retry_delay", lambda attempt: 0)
    responses = [
        httpx.Response(200, content=sse({"error": {"code": 503}})),
        httpx.Response(200, content=sse({"choices": [{"delta": {"content": "OK"}}]}, "[DONE]")),
    ]
    requests, _ = mock_http(lambda request: responses.pop(0))
    quota = RecordingQuota()
    gateway = InferenceGateway(quota)

    async def run():
        return [chunk async for chunk in gateway.stream_text("openrouter/free", "Prompt")]

    assert asyncio.run(run()) == ["OK"]
    assert len(requests) == 2 and len(quota.calls) == 2


def test_gateway_stream_does_not_retry_after_emitting_text(monkeypatch, free_catalog, mock_http):
    monkeypatch.setattr(inference_gateway, "_retry_delay", lambda attempt: 0)
    responses = [
        httpx.Response(200, content=sse(
            {"choices": [{"delta": {"content": "Hel"}}]},
            {"error": {"code": 503}},
        )),
        httpx.Response(200, content=sse({"choices": [{"delta": {"content": "should not run"}}]}, "[DONE]")),
    ]
    requests, _ = mock_http(lambda request: responses.pop(0))
    gateway = InferenceGateway(RecordingQuota())

    async def run():
        chunks = []
        async for chunk in gateway.stream_text("openrouter/free", "Prompt"):
            chunks.append(chunk)
        return chunks

    with pytest.raises(service.OpenRouterError) as caught:
        asyncio.run(run())
    assert caught.value.status_code == 503
    assert caught.value.detail["error"] == "model_overload"
    assert len(requests) == 1
