# R-40 — RuntimeOS Python client foundation

**Status:** IMPLEMENTED — pending exact-SHA CI validation.

RuntimeOS now includes the first Python application SDK under sdks/python.
The runtimeos-client distribution exposes a synchronous RuntimeOSClient.execute
transport for the canonical POST /v1/execute contract. It uses the existing
contract; it does not implement inference, provider routing, model selection
or authorization.

## Included capabilities

- Canonical request forwarding without changing request fields.
- Static bearer key or per-request access-token supplier.
- Request-ID propagation, configurable timeout and injected HTTPX transport.
- Normalized HTTP/network errors with retryable classification; no automatic
  replay or retry.
- Safe lifecycle callbacks that omit credentials and request bodies.
- Python packaging, usage documentation and focused contract/transport tests.

The SDK is synchronous and non-streaming in this first release. Async and SSE
support are explicitly deferred; Meeting Intelligence Q&A currently needs the
non-streaming execution contract. The SDK does not claim an MI integration:
that consumer migration and end-to-end acceptance remain a separate review
stage under R-40.

## Security boundary

The SDK sends tenant fields as request assertions. RuntimeOS authentication
and policy middleware must bind those assertions to the authenticated
principal. The SDK never treats a caller-supplied organization or application
ID as authenticated identity and never embeds credentials in request bodies
or telemetry callbacks.

## Validation

Pending exact-SHA GitHub Actions run after publication.
