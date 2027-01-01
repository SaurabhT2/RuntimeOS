# R-09 — Canonical execution contract

**Updated:** 2027-01-01  
**Status:** VERIFIED — full repository CI passed on the published commit.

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

## Closure evidence

- **Status: VERIFIED** for repository-level canonical contract acceptance.
- GitHub Actions run #366 (ID `53120663016`) passed on commit `4ebc4764802d9b953efc1f8fcf711c0a4d31ef90`; [run details](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53120663016).
- CI passed format, build, model-registry and runtime-configuration migrations, durable credential and principal migrations, dependency graph, lint, typecheck and the full coverage test task with service dependencies provisioned.
- The later R-13 acceptance and current-main CI run #392 also passed, providing subsequent regression evidence for the extended contract and explicit selection path.
- R-09 owns the versioned request/response/error and trusted execution-context contract. Enforcement of explicit model/provider pins is separately recorded under R-13 and is not inferred solely from schema validation.
- This is repository-level CI acceptance, not production deployment evidence.
