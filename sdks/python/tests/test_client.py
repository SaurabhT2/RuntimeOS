from __future__ import annotations
import json
import httpx
import pytest
from runtimeos import RuntimeOSClient, RuntimeOSHTTPError, RuntimeOSNetworkError

def test_execute_forwards_contract_unchanged_and_authenticates_per_request() -> None:
    tokens = iter(["token-one", "token-two"])
    seen: list[httpx.Request] = []
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"requestId": request.headers["x-request-id"],
                                        "output": {"text": "grounded result"}})
    http = httpx.Client(transport=httpx.MockTransport(handler))
    sdk = RuntimeOSClient("https://runtime.example/", get_access_token=lambda: next(tokens), client=http)
    payload = {"contractVersion": "1.1", "task": "summarization",
               "input": {"text": "meeting transcript"},
               "tenant": {"organizationId": "org-1", "applicationId": "meeting-intelligence"},
               "selection": {"mode": "automatic"}}
    first = sdk.execute(payload, request_id="mi-request-1")
    second = sdk.execute(payload, request_id="mi-request-2")
    assert first["output"]["text"] == "grounded result"
    assert [r.headers["authorization"] for r in seen] == ["Bearer token-one", "Bearer token-two"]
    assert [r.headers["x-request-id"] for r in seen] == ["mi-request-1", "mi-request-2"]
    assert [r.url.path for r in seen] == ["/v1/execute", "/v1/execute"]
    assert [json.loads(r.read()) for r in seen] == [payload, payload]
    assert second["requestId"] == "mi-request-2"

def test_api_key_and_response_callback_are_supported() -> None:
    events: list[dict] = []
    http = httpx.Client(transport=httpx.MockTransport(
        lambda request: httpx.Response(200, json={"ok": True})))
    sdk = RuntimeOSClient("https://runtime.example", api_key="secret",
                          client=http, on_response=events.append)
    assert sdk.execute({"task": "summarization", "input": {},
                        "tenant": {"organizationId": "org"}}) == {"ok": True}
    assert events[0]["status"] == 200
    assert "secret" not in repr(events)

def test_http_errors_are_normalized_without_retrying() -> None:
    errors: list[dict] = []
    http = httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(
        403, json={"error": {"code": "POLICY_DENIED", "message": "Denied"}})))
    sdk = RuntimeOSClient("https://runtime.example", api_key="secret",
                          client=http, on_error=errors.append)
    with pytest.raises(RuntimeOSHTTPError) as raised:
        sdk.execute({"task": "summarization"})
    assert raised.value.code == "POLICY_DENIED"
    assert raised.value.status_code == 403
    assert not raised.value.retryable
    assert errors[0]["code"] == "POLICY_DENIED"
    assert "secret" not in repr(errors)

def test_server_errors_are_classified_retryable_but_not_replayed() -> None:
    calls = 0
    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(503, json={"message": "unavailable"})
    http = httpx.Client(transport=httpx.MockTransport(handler))
    sdk = RuntimeOSClient("https://runtime.example", client=http)
    with pytest.raises(RuntimeOSHTTPError) as raised:
        sdk.execute({"task": "summarization"})
    assert raised.value.retryable
    assert calls == 1

def test_timeout_is_normalized() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out", request=request)
    http = httpx.Client(transport=httpx.MockTransport(handler))
    sdk = RuntimeOSClient("https://runtime.example", client=http)
    with pytest.raises(RuntimeOSNetworkError) as raised:
        sdk.execute({"task": "summarization"})
    assert raised.value.code == "TIMEOUT"
    assert raised.value.retryable

def test_invalid_configuration_fails_fast() -> None:
    with pytest.raises(ValueError):
        RuntimeOSClient("")
    with pytest.raises(ValueError):
        RuntimeOSClient("https://runtime.example", api_key="a", get_access_token=lambda: "b")
    with pytest.raises(ValueError):
        RuntimeOSClient("https://runtime.example", timeout=0)

def test_embed_uses_governed_endpoint_and_preserves_tenant_and_input() -> None:
    seen: list[httpx.Request] = []
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"object": "list", "dimensions": 3,
            "data": [{"object": "embedding", "index": 0, "embedding": [0.1, 0.2, 0.3]}]})
    http = httpx.Client(transport=httpx.MockTransport(handler))
    sdk = RuntimeOSClient("https://runtime.example", api_key="secret", client=http)
    tenant = {"organizationId": "org-1", "workspaceId": "ws-1"}
    result = sdk.embed(["meeting transcript"], tenant, request_id="embedding-1")
    assert result["dimensions"] == 3
    assert seen[0].url.path == "/v1/embeddings"
    assert seen[0].headers["authorization"] == "Bearer secret"
    assert seen[0].headers["x-request-id"] == "embedding-1"
    assert json.loads(seen[0].read()) == {"input": ["meeting transcript"], "tenant": tenant}


def test_embed_normalizes_policy_errors_without_retrying() -> None:
    calls = 0
    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(403, json={"error": {"code": "FORBIDDEN", "message": "Denied"}})
    sdk = RuntimeOSClient("https://runtime.example", client=httpx.Client(
        transport=httpx.MockTransport(handler)))
    with pytest.raises(RuntimeOSHTTPError) as raised:
        sdk.embed("text", {"organizationId": "org-1"})
    assert raised.value.code == "FORBIDDEN"
    assert calls == 1
