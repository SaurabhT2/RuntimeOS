# R-10 — RuntimeOS client SDK

**Updated:** 2027-01-01  
**Status:** IMPLEMENTED — focused validation passed; full repository CI/publication evidence pending.

## Requirement and acceptance boundary

R-10 supplies application teams with a typed RuntimeOS client supporting authentication, timeout, streaming, cancellation, error mapping, request IDs and telemetry, plus documented application integration. It is a transport client over the canonical R-09 contract, not a second orchestration or provider abstraction.

## Design

ADR-0039 defines `@ai-gateway/client-sdk` as a TypeScript Fetch-based SDK. It consumes `ExecuteRequest` and `ExecuteResponse` from `@ai-gateway/core-contracts`; it does not fork those types or reinterpret provider/model selection. Authentication uses a per-request token supplier or static bearer key. Request IDs are propagated in `x-request-id`. Streaming uses an async iterator over SSE frames. Typed errors carry status, gateway code, request ID and retryability. No automatic retries are performed because execution may be non-idempotent.

## Implementation

- Added workspace package `packages/client-sdk` and public exports.
- Added `RuntimeOSClient` and `createRuntimeOSClient`, typed `execute()` and `stream()` methods.
- Added static and dynamic bearer authentication, custom headers and injectable Fetch for testing.
- Added request ID generation/propagation and lifecycle telemetry callbacks.
- Added timeout and AbortSignal handling, typed timeout/abort/network/gateway errors and retryability classification.
- Added SSE event parsing and JSON/plain-text data handling.
- Added application integration README with authentication, execution, streaming and error examples.
- Added focused unit tests for auth, request IDs, gateway error mapping, retryability, cancellation, SSE and configuration.

## Validation

Initial package validation: 7/7 tests passed; lint, typecheck and build passed after correcting a lint-only unused import. Full repository validation and GitHub CI are required before declaring VERIFIED.

## Security and compatibility

- Never log bearer credentials, request bodies or response payloads from telemetry hooks.
- The SDK does not trust caller-supplied identity or make authorization decisions.
- Canonical request fields are forwarded unchanged; omission of v1.1 markers preserves legacy server behavior.
- No automatic retries; callers must make retry decisions using application-level idempotency guarantees.

## Completion evidence

To be updated with CI run, PR, merge commit and main-branch verification after publication.
