# R-10 — RuntimeOS client SDK

**Updated:** 2027-01-01  
**Status:** VERIFIED — merged to main; full repository CI passed on the exact PR head.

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

Focused package validation: 7/7 tests passed; lint, typecheck and build passed. Full GitHub Actions run #382 passed on the exact PR head, including format, full workspace build, database migrations, Vault Transit integration, dependency graph, lint, typecheck and the full coverage suite with service-backed dependencies.

## Security and compatibility

- Never log bearer credentials, request bodies or response payloads from telemetry hooks.
- The SDK does not trust caller-supplied identity or make authorization decisions.
- Canonical request fields are forwarded unchanged; omission of v1.1 markers preserves legacy server behavior.
- No automatic retries; callers must make retry decisions using application-level idempotency guarantees.

## Completion evidence

- PR #14: https://github.com/SaurabhT2/RuntimeOS/pull/14 (merged by squash).\n- Tested PR head: `986a54291056572262515aa0ab3e5a5e1e8a75b9`.\n- Merge commit: `0c97f72dedf12e3d669c5a770f297842ec56ff30`.\n- GitHub Actions run #382: https://github.com/SaurabhT2/RuntimeOS/actions/runs/53124231409 — success on the exact PR head.\n- Roadmap/handoff main commits: `fddac2d72bce7bcabda5b2d81c8341552bb86b69` and `bb5d8f77bd5e658b072dd81585384e508ed415b7`.\n- R-10 implementation and validation: 100% / 100%.
