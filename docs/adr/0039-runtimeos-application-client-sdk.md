# ADR-0039: RuntimeOS application client SDK

**Status:** Accepted for R-10 implementation  
**Date:** 2027-01-01  
**Related:** ADR-0038 (Canonical Execution Contract v1.1)

## Context

Application teams need a stable, typed integration surface for RuntimeOS. Directly reimplementing authentication headers, request correlation, timeout/cancellation behavior, streaming parsing and error normalization in each application creates inconsistent operational behavior and increases integration risk.

## Decision

1. Provide a transport-only TypeScript package, `@ai-gateway/client-sdk`, built on the public `@ai-gateway/core-contracts` request/response types. The SDK does not implement inference, routing, provider selection, authorization policy or credential issuance.
2. Support bearer authentication using either a static API key or an asynchronous token supplier. The token supplier is evaluated per request to support rotation and refresh.
3. Send a caller-supplied request ID or generate one and propagate it using `x-request-id`. Expose request/response/error lifecycle callbacks with duration and status metadata; never include credentials or request bodies in telemetry callbacks.
4. Provide a configurable request timeout and `AbortSignal` cancellation. Normalize timeout, caller cancellation, gateway HTTP errors and network errors into typed client errors.
5. Support execution through the canonical `/v1/execute` endpoint and Server-Sent Events through `/v1/execute/stream`. Stream data is exposed as an async iterable; JSON data fields are parsed while plain-text data remains text.
6. Do not automatically retry execution calls. Retry safety and idempotency are application/gateway concerns; the SDK exposes a retryable classification but does not replay potentially non-idempotent work.
7. Forward canonical request payloads unchanged, preserving v1 compatibility and additive v1.1 selection fields. Authentication and authorization remain server-enforced.

## Consequences

Applications gain one typed, observable integration contract. RuntimeOS remains the authority for identity, policy and execution. The initial SDK is TypeScript/Fetch based; other language SDKs can be added later against the same API contract without changing server semantics.
