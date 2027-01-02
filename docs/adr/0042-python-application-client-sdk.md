# ADR-0042: Python application client SDK

**Status:** Accepted for R-40 implementation
**Date:** 2027-01-03
**Related:** ADR-0038 (Canonical Execution Contract v1.1), ADR-0039 (TypeScript application client SDK)

## Context

Python applications need to consume the same canonical RuntimeOS execution contract as TypeScript applications. Meeting Intelligence's API is Python-based; requiring it to call a bespoke provider endpoint or maintain a second inference-routing implementation would undermine RuntimeOS as the application-agnostic control plane.

## Decision

1. Provide a transport-only runtimeos-client Python distribution under sdks/python, exposing RuntimeOSClient.execute for the canonical POST /v1/execute endpoint.
2. Forward the caller's canonical request dictionary without changing its contract fields. The SDK does not choose providers/models, perform inference, issue credentials or authorize requests.
3. Support a static bearer API key or a per-request access-token supplier, request-ID propagation, configurable timeout, injected HTTP transport, lifecycle callbacks and normalized provider-neutral HTTP/network errors.
4. Do not automatically retry execution calls. Retryability is classified for application-level handling; the SDK must not replay non-idempotent requests implicitly.
5. RuntimeOS authentication middleware remains authoritative for principal and tenant binding. Caller-supplied tenant values are assertions and never proof of identity.

## Consequences

Python consumers can use the same governance and execution path as TypeScript consumers. The initial Python SDK is synchronous and supports non-streaming execution; async and streaming interfaces may be added later without changing the canonical wire contract.
