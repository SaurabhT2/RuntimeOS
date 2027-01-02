"""Transport-only synchronous RuntimeOS client."""
from __future__ import annotations
import time
import uuid
from collections.abc import Callable, Mapping
from typing import Any
import httpx
from .errors import RuntimeOSHTTPError, RuntimeOSNetworkError

TokenSupplier = Callable[[], str]

class RuntimeOSClient:
    """Authenticated client for the canonical POST /v1/execute contract.

    Routing, model selection, authorization and provider execution remain
    RuntimeOS concerns. No automatic retries are performed.
    """
    def __init__(self, base_url: str, *, api_key: str | None = None,
                 get_access_token: TokenSupplier | None = None,
                 headers: Mapping[str, str] | None = None, timeout: float = 30.0,
                 client: httpx.Client | None = None,
                 on_request: Callable[[dict[str, Any]], None] | None = None,
                 on_response: Callable[[dict[str, Any]], None] | None = None,
                 on_error: Callable[[dict[str, Any]], None] | None = None) -> None:
        if not base_url.strip():
            raise ValueError("base_url is required")
        if api_key and get_access_token:
            raise ValueError("Specify api_key or get_access_token, not both")
        if timeout <= 0:
            raise ValueError("timeout must be positive")
        self._base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._get_access_token = get_access_token
        self._headers = dict(headers or {})
        self._timeout = timeout
        self._client = client or httpx.Client(timeout=timeout)
        self._owns_client = client is None
        self._on_request = on_request
        self._on_response = on_response
        self._on_error = on_error

    def execute(self, request: Mapping[str, Any], *, request_id: str | None = None,
                timeout: float | None = None,
                headers: Mapping[str, str] | None = None) -> dict[str, Any]:
        """Execute one canonical request and return its decoded response object."""
        if timeout is not None and timeout <= 0:
            raise ValueError("timeout must be positive")
        correlation_id = request_id or str(uuid.uuid4())
        started = time.monotonic()
        outgoing = {
            "accept": "application/json", "content-type": "application/json",
            "x-request-id": correlation_id, **self._headers, **dict(headers or {}),
        }
        token = self._get_access_token() if self._get_access_token else self._api_key
        if token:
            outgoing["authorization"] = f"Bearer {token}"
        event = {"request_id": correlation_id, "method": "POST",
                 "url": f"{self._base_url}/v1/execute"}
        try:
            if self._on_request:
                self._on_request(event.copy())
            response = self._client.post(
                f"{self._base_url}/v1/execute", json=dict(request), headers=outgoing,
                timeout=timeout if timeout is not None else self._timeout,
            )
            elapsed = (time.monotonic() - started) * 1000
            if not response.is_success:
                body = self._decode(response)
                record = body if isinstance(body, dict) else {}
                nested = record.get("error") if isinstance(record.get("error"), dict) else record
                message = nested.get("message") if isinstance(nested.get("message"), str) else (
                    f"RuntimeOS request failed ({response.status_code})"
                )
                error = RuntimeOSHTTPError(
                    message,
                    code=nested.get("code") if isinstance(nested.get("code"), str) else f"HTTP_{response.status_code}",
                    request_id=correlation_id, status_code=response.status_code,
                    retryable=response.status_code in (408, 429) or response.status_code >= 500,
                    details=nested.get("details"),
                )
                raise error
            result = self._decode(response)
            if not isinstance(result, dict):
                raise RuntimeOSNetworkError(
                    "RuntimeOS returned a non-object response", code="INVALID_RESPONSE",
                    request_id=correlation_id, status_code=response.status_code,
                )
            if self._on_response:
                self._on_response({"request_id": correlation_id, "status": response.status_code,
                                   "duration_ms": elapsed})
            return result
        except RuntimeOSHTTPError as error:
            self._emit_error(error, correlation_id, started)
            raise
        except httpx.TimeoutException as cause:
            error = RuntimeOSNetworkError("RuntimeOS request timed out", code="TIMEOUT",
                                          request_id=correlation_id, retryable=True)
            self._emit_error(error, correlation_id, started)
            raise error from cause
        except httpx.HTTPError as cause:
            error = RuntimeOSNetworkError("RuntimeOS network request failed",
                                          code="NETWORK_ERROR", request_id=correlation_id,
                                          retryable=True)
            self._emit_error(error, correlation_id, started)
            raise error from cause


    def embed(self, input: str | list[str], tenant: Mapping[str, Any], *,
              request_id: str | None = None, timeout: float | None = None,
              headers: Mapping[str, str] | None = None) -> dict[str, Any]:
        """Create governed embeddings; provider/model selection stays in RuntimeOS."""
        if timeout is not None and timeout <= 0:
            raise ValueError("timeout must be positive")
        payload = {"input": input, "tenant": dict(tenant)}
        correlation_id = request_id or str(uuid.uuid4())
        started = time.monotonic()
        outgoing = {
            "accept": "application/json", "content-type": "application/json",
            "x-request-id": correlation_id, **self._headers, **dict(headers or {}),
        }
        token = self._get_access_token() if self._get_access_token else self._api_key
        if token:
            outgoing["authorization"] = f"Bearer {token}"
        event = {"request_id": correlation_id, "method": "POST",
                 "url": f"{self._base_url}/v1/embeddings"}
        try:
            if self._on_request:
                self._on_request(event.copy())
            response = self._client.post(
                f"{self._base_url}/v1/embeddings", json=payload, headers=outgoing,
                timeout=timeout if timeout is not None else self._timeout,
            )
            elapsed = (time.monotonic() - started) * 1000
            if not response.is_success:
                body = self._decode(response)
                record = body if isinstance(body, dict) else {}
                nested = record.get("error") if isinstance(record.get("error"), dict) else record
                message = nested.get("message") if isinstance(nested.get("message"), str) else (
                    f"RuntimeOS request failed ({response.status_code})"
                )
                error = RuntimeOSHTTPError(
                    message,
                    code=nested.get("code") if isinstance(nested.get("code"), str) else f"HTTP_{response.status_code}",
                    request_id=correlation_id, status_code=response.status_code,
                    retryable=response.status_code in (408, 429) or response.status_code >= 500,
                    details=nested.get("details"),
                )
                raise error
            result = self._decode(response)
            if not isinstance(result, dict) or not isinstance(result.get("data"), list):
                raise RuntimeOSNetworkError(
                    "RuntimeOS returned an invalid embedding response", code="INVALID_RESPONSE",
                    request_id=correlation_id, status_code=response.status_code,
                )
            if self._on_response:
                self._on_response({"request_id": correlation_id, "status": response.status_code,
                                   "duration_ms": elapsed})
            return result
        except RuntimeOSHTTPError as error:
            self._emit_error(error, correlation_id, started)
            raise
        except httpx.TimeoutException as cause:
            error = RuntimeOSNetworkError("RuntimeOS request timed out", code="TIMEOUT",
                                          request_id=correlation_id, retryable=True)
            self._emit_error(error, correlation_id, started)
            raise error from cause
        except httpx.HTTPError as cause:
            error = RuntimeOSNetworkError("RuntimeOS network request failed",
                                          code="NETWORK_ERROR", request_id=correlation_id,
                                          retryable=True)
            self._emit_error(error, correlation_id, started)
            raise error from cause

    @staticmethod
    def _decode(response: httpx.Response) -> Any:
        if not response.content:
            return {}
        try:
            return response.json()
        except ValueError:
            return response.text

    def _emit_error(self, error: RuntimeOSClientError, request_id: str,
                    started: float) -> None:
        if self._on_error:
            self._on_error({"request_id": request_id, "code": error.code,
                            "status": error.status_code,
                            "duration_ms": (time.monotonic() - started) * 1000,
                            "retryable": error.retryable})

    def close(self) -> None:
        """Close the underlying HTTP client when this instance owns it."""
        if self._owns_client:
            self._client.close()

    def __enter__(self) -> RuntimeOSClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()
