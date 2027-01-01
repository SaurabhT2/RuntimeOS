# R-21 â€” Credential Ownership and Fallback Policy

**Status:** Implemented; full-workspace validation and hosted CI verification pending.

## Requirement

Define the credential ownership hierarchy and allowed fallback transitions, prevent cross-tenant or implicit global platform credential use, and retain an auditable explanation of resolution decisions without exposing secrets.

## Implementation

- `packages/credential-resolver/src/resolution-chain.ts` derives the most-specific owner from the authenticated tenant context and applies a validated, ordered fallback policy. The configured priority is treated as a candidate-scope allow-list and cannot reorder or widen the policy.
- Tenant-scoped lookups require valid owner IDs. The existing DB scope resolver/store isolation remains in force; fallback transitions cannot move to a sibling or narrower scope.
- Platform credentials are not an implicit fallback. They require both `allowPlatformFallback: true` and an explicit `platform` transition for the request's owner scope.
- `resolveWithTrace` exposes owner, attempted scopes and policy-blocked scopes only. `DefaultCredentialResolver` writes this information into the existing audit detail, without credential keys or references.
- The fallback policy is snapshotted at chain construction so caller-side mutation cannot widen an already-validated policy.
- `packages/config` carries the default policy in `GatewayConfig`. Gateway Runtime injects the policy into `DefaultResolutionChain¶»§q«^