import asyncio
import json

import httpx
import pytest

from app.services import openrouter_service as service


MODELS = (
    "nvidia/nemotron-3.5-lightning:free",
    "google/gemma-4-31b-it:free",
)
PRIVATE = "private-provider-detail-or-secret"


@pytest.fixture(autouse=True)
def server_key(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-server-key")


@pytest.fixture
def mock_provider(monkeypatch):
    client_class = httpx.AsyncClient
    requests = []
    options = []

    def install(response=None, error=None):
        def handle(request):
            requests.append(request)
            if error:
                raise error
            return response

        def client(**kwargs):
            options.append(kwargs)
            return client_class(transport=httpx.MockTransport(handle), **kwargs)

        monkeypatch.setattr(service.httpx, "AsyncClient", client)
        return requests, options

    return install


def generate(model=MODELS[0]):
    return asyncio.run(service.generate_openrouter_answer(model, "Grounded prompt"))


def completion(content=" Answer ", **message):
    return {"choices": [{"message": {"role": "assistant", "content": content, **message}}]}


def assert_error(status, code):
    with pytest.raises(service.OpenRouterError) as caught:
        generate()
    error = caught.value
    assert error.status_code == status
    assert error.detail["error"] == code
    assert error.detail["message"]
    assert error.detail["suggestion"]
    assert PRIVATE not in str(error)
    assert PRIVATE not in json.dumps(error.detail)
    assert error.__cause__ is None
    return error


@pytest.mark.parametrize("model", MODELS)
def test_exact_free_model_request(model, mock_provider):
    requests, options = mock_provider(httpx.Response(200, json=completion()))
    assert set(service.OPENROUTER_MODELS) == set(MODELS)
    assert generate(model) == "Answer"
    assert len(requests) == 1
    request = requests[0]
    assert request.method == "POST"
    assert str(request.url) == "https://openrouter.ai/api/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer test-server-key"
    body = json.loads(request.content)
    assert body == {
        "model": model,
        "messages": [{"role": "user", "content": "Grounded prompt"}],
        "max_tokens": 2048,
        "stream": False,
        "provider": {
            "allow_fallbacks": False,
            "max_price": {"prompt": 0, "completion": 0, "request": 0},
        },
    }
    assert options[0]["follow_redirects"] is False
    timeout = options[0]["timeout"]
    assert 0 < timeout.connect <= 10
    assert 0 < timeout.read <= 90


@pytest.mark.parametrize("model", MODELS)
@pytest.mark.parametrize("reasoning", [False, True])
def test_explicit_reasoning_setting_preserves_token_budget(model, reasoning, mock_provider):
    requests, _ = mock_provider(httpx.Response(200, json=completion()))
    assert asyncio.run(service.generate_openrouter_answer(
        model, "Grounded prompt", reasoning=reasoning,
    )) == "Answer"
    assert len(requests) == 1
    body = json.loads(requests[0].content)
    assert body["reasoning"] == {"enabled": reasoning}
    assert body["max_tokens"] == 2048
    assert body["provider"] == {
        "allow_fallbacks": False,
        "max_price": {"prompt": 0, "completion": 0, "request": 0},
    }


@pytest.mark.parametrize("model", ["", "openrouter/free", "google/gemma-4-31b-it", "other:free"])
def test_rejects_unlisted_model_without_network(model, mock_provider):
    requests, _ = mock_provider()
    with pytest.raises(service.OpenRouterError) as caught:
        generate(model)
    assert caught.value.status_code == 400
    assert requests == []


def test_rejects_decisions_only_perplexity_model_without_network(mock_provider):
    requests, _ = mock_provider(httpx.Response(200, json=completion()))
    with pytest.raises(service.OpenRouterError) as caught:
        generate("perplexity/pplx-decider-v1.3:free")
    assert caught.value.status_code == 400
    assert caught.value.detail["error"] == "unsupported_model"
    assert requests == []


@pytest.mark.parametrize("key", [None, "", "   ", "invalid\nkey", "invalid key", "invalidé"])
def test_missing_or_invalid_server_key_is_configuration_error(key, monkeypatch, mock_provider):
    requests, _ = mock_provider()
    if key is None:
        monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    else:
        monkeypatch.setenv("OPENROUTER_API_KEY", key)
    assert_error(503, "provider_configuration")
    assert requests == []


def test_reads_server_key_at_call_time(monkeypatch, mock_provider):
    requests, _ = mock_provider(httpx.Response(200, json=completion()))
    generate()
    monkeypatch.setenv("OPENROUTER_API_KEY", "replacement-test-key")
    generate()
    assert requests[1].headers["authorization"] == "Bearer replacement-test-key"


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
def test_neutral_http_errors(status, expected, code, mock_provider, capsys, caplog):
    requests, _ = mock_provider(httpx.Response(
        status, json={"error": {"message": PRIVATE, "metadata": PRIVATE}},
        headers={"location": "https://other.invalid", "retry-after": PRIVATE},
    ))
    assert_error(expected, code)
    assert len(requests) == 1
    assert PRIVATE not in capsys.readouterr().out + caplog.text


@pytest.mark.parametrize("status, code", [
    (401, "provider_configuration"),
    (404, "model_unavailable"),
    (429, "model_overload"),
    (503, "model_overload"),
    (504, "provider_timeout"),
    (524, "provider_timeout"),
    (529, "model_overload"),
])
def test_embedded_error_in_success_response(status, code, mock_provider):
    mock_provider(httpx.Response(200, json={
        "error": {"code": status, "message": PRIVATE}, **completion(),
    }))
    expected = 429 if status == 429 else 504 if status in (504, 524) else 503
    assert_error(expected, code)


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
def test_malformed_or_empty_response(payload, mock_provider):
    mock_provider(httpx.Response(200, json=payload))
    assert_error(502, "provider_error")


def test_malformed_json(mock_provider):
    mock_provider(httpx.Response(200, content=b"not json"))
    assert_error(502, "provider_error")


def test_extracts_text_parts_not_reasoning_or_tools(mock_provider):
    mock_provider(httpx.Response(200, json=completion([
        {"type": "text", "text": " First "},
        {"type": "reasoning", "text": PRIVATE},
        {"type": "text", "text": "Second "},
    ], reasoning=PRIVATE, tool_calls=[{"function": {"arguments": PRIVATE}}])))
    assert generate() == "First\nSecond"


@pytest.mark.parametrize("error, status, code", [
    (httpx.ReadTimeout(PRIVATE), 504, "provider_timeout"),
    (httpx.ConnectTimeout(PRIVATE), 504, "provider_timeout"),
    (httpx.ConnectError(PRIVATE), 502, "provider_error"),
    (httpx.RemoteProtocolError(PRIVATE), 502, "provider_error"),
])
def test_transport_errors_are_sanitized(error, status, code, mock_provider):
    requests, _ = mock_provider(error=error)
    assert_error(status, code)
    assert len(requests) == 1


def test_truncated_completion_is_not_presented_as_finished(mock_provider):
    payload = completion("Only half an answer")
    payload["choices"][0]["finish_reason"] = "length"
    mock_provider(httpx.Response(200, json=payload))
    assert_error(502, "provider_error")
