# ADR-0028: Bind Execution Tenant to Authenticated Gateway Identity

**Status:** Accepted — implementation and full verification workflow passed on the formatted source tree; final-head standard CI rerun pending  
**Date:** 2026-12-13  
**Scope:** All public inference execution routes in `gateway-runtime`.

## Context

The public v1 `ExecuteRequest` and pipeline request carry tenant identifiers in their JSON bodies. The gateway also authenticates a gateway API key and resolves an `AuthContext` containing the tenant and role assigned to that key.

The current implementation does not bind these two sources of identity:

- `MiddlewarePipeline.run()` authenticates the API key and uses `auth.tenant` for rate limiting, but its downstream callback receives the original `ExecuteRequest`; the request's body-supplied `tenant` is not replaced or compared with `auth.tenant`.
- `handleExecuteStream()` authenticates and rate-limits using `auth.tenant`, then passes the original body tenant to `orchestrator.executeStream()`.
- `handleExecutePipeline()` authenticates and rate-limits using `auth.tenant`, then passes the pipeline body tenant to `executePipeline()`.
- Credential resolution, execution telemetry and budget spend recording consume the execution request's tenant. Pipeline steps inherit the pipeline tenant.

Therefore a caller with a valid key can potentially cause execution to be attributed and resolved under a different tenant from the one authenticated. This undermines tenant isolation, credential ownership, cache partitioning and spend attribution. The body tenant is currently an authority source even though it is caller-controlled.

## Decision

**Accepted: the authenticated identity is the sole authority for effective tenant context. Request-body tenant fields are compatibility assertions only.**

For every execution route:

1. Authenticate the gateway key and resolve the principal's authorized tenant scope.
2. Derive an effective tenant context from the authenticated principal.
3. If a v1 request includes tenant fields, compare each supplied field against the authenticated principal's permitted scope. Reject any mismatch or attempted scope widening.
4. Pass only the effective authenticated tenant into orchestration, credential resolution, cache partitioning, usage/budget attribution, telemetry and audit.
5. Apply identical behavior to non-streaming, streaming and pipeline execution. Pipeline steps inherit the effective tenant and cannot override it.
6. Do not silently rewrite a mismatching request and continue. Reject it so clients cannot mistake an authorization failure for successful cross-tenant execution.
7. Keep the existing v1 tenant fields during the compatibility period. A later API version may remove caller-supplied tenant fields entirely because identity is established by authentication.

## Error semantics

Add an additive `FORBIDDEN` gateway error code mapped to HTTP 403. Keep `CREDENTIAL_INVALID` for missing/invalid authentication and `INVALID_SCHEMA` for malformed request bodies. Do not overload either code for an authenticated caller attempting to cross a tenant boundary.

The error response must not disclose whether the target tenant or resource exists.

## Principal model follow-up

This ADR binds tenant context to the currently available API-key identity mapping. It does not fully define application/service principals, delegated user identity, or the organization/workspace/project authorization hierarchy. Those require a separate identity-model ADR before public management APIs are introduced.

## Consequences

- Existing clients continue to send the v1 tenant object, but it must match their authenticated identity.
- Any client relying on body-supplied tenant overrides will begin receiving HTTP 403 and must obtain a key scoped to the intended tenant.
- Credential lookup and usage/budget attribution become consistent with the authenticated tenant.
- Cache keys and rate-limit partitions must use the same effective tenant context.
- A dedicated authorization error is added to the frozen v1 error union through the ADR-0001 additive-extension process.

## Implementation and verification

Implemented on the Phase 0 branch:

- Added `FORBIDDEN` to the additive `GatewayErrorCode` union and mapped it to HTTP 403.
- Added shared `resolveAuthenticatedTenant()` in the middleware package. Supplied body fields must match authenticated fields; omitted child scope is inherited from the authenticated identity; caller-supplied scope not granted by the key is rejected.
- Applied the helper in non-streaming middleware, streaming route and pipeline route. Cache lookup and downstream execution now receive the effective authenticated tenant.
- Added regression tests for cross-organization mismatch on all three routes, child-scope widening, and authenticated child-scope inheritance.

Verification evidence: [workflow run #49195533754](https://github.com/SaurabhT2/RuntimeOS/actions/runs/49195533754) passed formatting, workspace build, dependency graph, lint, typecheck and test-with-coverage. The final PR head subsequently changed CI ordering and removed the temporary verification workflow; standard CI on that exact head remains pending.

- Introduce one shared helper for resolving and validating effective tenant context; avoid three independent implementations.
- Update non-streaming, streaming and pipeline routes to use that helper before any cache lookup, provider call or spend operation.
- Ensure the middleware downstream contract receives the effective request (or explicit trusted context), not an untrusted body tenant.
- Add negative tests for tenant mismatch and partial-scope widening across all three execution routes.
- Assert mismatch rejection occurs before credential resolution, provider invocation, cache access, pipeline step execution and budget recording.
- Assert all downstream attribution uses the authenticated tenant.
- Keep the final-head standard CI run as a merge/release gate; do not treat this ADR as release certification until it passes.

## Alternatives considered

1. **Trust the body tenant and use the API key only for rate limiting.** Rejected: authentication would not establish the tenant security boundary.
2. **Silently overwrite body tenant with authenticated tenant.** Rejected for v1: it conceals caller mistakes and makes authorization behavior difficult to diagnose. Reject mismatches explicitly.
3. **Remove tenant fields from v1 immediately.** Rejected: breaking change for existing clients. Retain them as assertions until a versioned contract can remove them safely.
4. **Allow a key to select any tenant by supplying a tenant ID.** Rejected: that turns tenant identifiers into authorization tokens.

## Relationship to other decisions

- ADR-0001: governs additive evolution of the frozen `core-contracts` package.
- ADR-0003: package boundaries remain enforced; identity enforcement belongs at the API/middleware boundary.
- ADR-0009: middleware configuration/authorization seam remains relevant.
- ADR-0022: durable budget ledger and explicit precedence remain in force; this ADR ensures tenant attribution entering that ledger is authenticated.
- Phase 0 baseline: `docs/phase0/PHASE-0-CONTRACT-SECURITY-BASELINE.md`.
