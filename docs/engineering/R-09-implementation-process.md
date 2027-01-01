# R-09 — Canonical execution contract

**Updated:** 2027-01-01  
**Status:** IMPLEMENTED — focused contract validation passed; full repository CI and publication evidence pending.

## Requirement and boundary

R-09 defines the stable, versioned request/response/error surface for application-agnostic execution. It must preserve legacy automatic routing, carry task/input/context/constraints and tenant assertions, support optional explicit provider/model selection, and represent trusted caller identity without treating request-body assertions as authentication.

## Design decision

ADR-0038 defines an additive v1.1 contract. Existing requests may omit `contractVersion` and `selection`; they retain v1 automatic-routing behavior. New callers can explicitly select `automatic` or `pinned`. A pin requires `providerId`; `modelId` is provider-scoped and cannot be supplied without its provider. The selection fields are hard constraints, not preferences.

`AuthenticatedExecutionContext` is a separate internal schema created by the gateway authentication boundary. It carries immutable principal UUID/type, authenticated organization/workspace/project/application/user scope and request correlation. It is not part of the caller-controlled request body. Gateway middleware remains responsible for binding request tenant assertions to the authenticated tenant and invoking authorization.

Responses may carry normalized selection metadata: requested and selected provider/model, mode and decision reason. Errors retain the provider-neutral `GatewayError` envelope and add `MODEL_SELECTION_REJECTED` for a non-enumerating failure when a requested pin cannot be honored. The v1.1 marker is optional on request/response and emitted on serialized errors.

## Implementation

- Added optional additive `contractVersion: "1.1"` to request and response schemas.
- Added discriminated automatic/pinned selection contract; model pins require provider IDs.
- Added optional response selection-decision metadata.
- Added typed `MODEL_SELECTION_REJECTED` error code and v1.1 error serialization marker.
- Added `AuthenticatedExecutionContext` and runtime schema for trusted identity/tenant attribution.
- Exported the trusted context from the core-contracts package and documented the trust boundary.
- Added ADR-0038 and updated package documentation.

## Focused validation

- `pnpm --filter @ai-gateway/core-contracts test` — **77 passed, 0 failed, 8 test files**.
- `pnpm --filter @ai-gateway/core-contracts lint` — passed.
- `pnpm --filter @ai-gateway/core-contracts typecheck` — passed.
- `pnpm --filter @ai-gateway/core-contracts build` — passed.
- Formatting applied with Prettier.

## Remaining closure gates

The focused package checks are not the final acceptance evidence. Full repository format, graph (460 modules / 931 dependencies), build, lint and typecheck passed. Full `pnpm test:coverage` reaches the existing `@ai-gateway/reliability` threshold failure locally: 44 passed / 2 Redis-backed tests skipped, 86.36% function coverage versus the 90% threshold. Do not weaken the threshold; CI must provision Redis and execute those tests. Confirm CI test execution and no regressions in downstream packages on the exact publication commit. R-09 defines the canonical contract; actual hard-pin candidate filtering/fallback enforcement remains a routing implementation concern and must not be claimed from schema validation alone. Do not mark R-09 VERIFIED until full CI passes on the published commit.
