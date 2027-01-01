# R-20 Implementation and Validation Record

**Requirement:** Capability access policy  
**Status:** IMPLEMENTED_AWAITING_CI; local validation passed  
**Baseline:** RuntimeOS main at `7f38691f1d035c9ba50e66b7873134f7feb37b41` (R-19 verified)  
**Date:** 2027-01-01

## Scope delivered

R-20 adds an independent default-deny capability authorization boundary. It does not treat a task's requested capability set as permission and does not replace R-05 principal/action RBAC or R-19 provider/model allowlists.

- A tenant baseline is mandatory for each principal type and organization.
- Workspace/project, role and immutable-principal rules intersect the tenant baseline; narrower rules cannot widen access.
- Explicit capability denials override all applicable grants.
- Capability checks cover structured output, tool calling, streaming, vision/audio input, embeddings, input/output modalities, reasoning-depth ceilings and context-window ceilings.
- The Policy Engine resolves capabilities from the shared Capability Registry even when Strategy Layer is disabled; a strategy-resolved capability set is reused when available.
- Capability authorization runs before model candidate selection, provider credential lookup and provider invocation.
- Missing policy, disallowed capability and unmapped task fail closed with stable reason codes.
- Redacted allow/deny decisions are emitted through `policy.capability_access.decision` telemetry.
- Gateway-server configuration is validated at startup through `CAPABILITY_ACCESS_POLICIES_JSON`; production PostgreSQL identity mode requires enforcement.

## Configuration

Set `CAPABILITY_ACCESS_POLICIES_JSON` to an array of `CapabilityAccessRule` objects. Each object requires `organizationId`, `principalType` and `allowedCapabilities`. Optional `workspaceId`/`projectId`, `role` or `principalId` narrow the rule. A rule cannot target both role and principal ID; application principals cannot use human roles. `deniedCapabilities`, `maxReasoningDepth` and `maxContextTokens` are optional. See `packages/policy-engine/README.md` for the canonical example and supported vocabulary.

Policy changes currently require a gateway restart. Dynamic policy-management APIs and durable policy CRUD are not part of R-20. No production environment variables or tenant policies were changed during implementation.

## Local validation evidence

- `@ai-gateway/policy-engine`: 127/127 tests passed; 96.56% statement/line coverage, 91.12% branch coverage and 100% function coverage.
- `@ai-gateway/gateway-runtime`: 134/134 tests passed, including an integration test proving the real shared Capability Registry denies a disallowed task capability while Strategy Layer is disabled.
- `@ai-gateway/gateway-server`: 47 tests passed; 7 external PostgreSQL integration tests skipped (3 identity-store, 1 credential-store, 2 runtime-config, 1 model-registry). Skips are not counted as passes.
- `@ai-gateway/vercel-adapter`: 28/28 tests passed, including matching `CAPABILITY_ACCESS_POLICIES_JSON` parsing and production enforcement defaults.
- Full workspace: format check passed; dependency graph passed (494 modules / 983 dependencies); build passed (32 tasks); lint passed; typecheck passed; full coverage passed (55 tasks).
- GitHub main-branch CI on the exact published commit remains the final release gate. PostgreSQL/Vault CI checks will be reported separately from the locally skipped integration tests.
