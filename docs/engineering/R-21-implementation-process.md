# R-21 — Credential Ownership and Fallback Policy

**Status:** Implemented; full-workspace validation and hosted CI verification pending.

## Requirement

Define the credential ownership hierarchy and allowed fallback transitions, prevent cross-tenant or implicit global platform credential use, and retain an auditable explanation of resolution decisions without exposing secrets.

## Implementation

- `packages/credential-resolver/src/resolution-chain.ts` derives the most-specific owner from the authenticated tenant context and applies a validated, ordered fallback policy. The configured priority is treated as a candidate-scope allow-list and cannot reorder or widen the policy.
- Tenant-scoped lookups require valid owner IDs. The existing DB scope resolver/store isolation remains in force; fallback transitions cannot move to a sibling or narrower scope.
- Platform credentials are not an implicit fallback. They require both `allowPlatformFallback: true` and an explicit `platform` transition for the request's owner scope.
- `resolveWithTrace` exposes owner, attempted scopes and policy-blocked scopes only. `DefaultCredentialResolver` writes this information into the existing audit detail, without credential keys or references.
- The fallback policy is snapshotted at chain construction so caller-side mutation cannot widen an already-validated policy.
- `packages/config` carries the default policy in `GatewayConfig`. Gateway Runtime injects the policy into `DefaultResolutionChain`. Both hosting adapters accept optional `CREDENTIAL_FALLBACK_POLICY_JSON`; absent an environment override, the versioned `GatewayConfig` policy is used.
- Invalid or out-of-order transitions and blank owner identifiers fail closed.

## Focused validation

- Credential Resolver: 195 passed, 1 skipped; 95.21% statements/lines, 91.64% branches, 98.59% functions.
- Gateway Runtime: 136/136 passed, including end-to-end HTTP/streaming/pipeline and explicit platform-fallback denial/opt-in tests.
- Gateway Server: 49 passed, 7 skipped (PostgreSQL integration tests require configured services).
- Vercel Adapter: 30/30 passed.
- Config: 51/51 passed.
- Typecheck passed for Config, Credential Resolver, Gateway Runtime, Gateway Server and Vercel Adapter.

## Security acceptance matrix

| Scenario                                                                 | Expected result                                                  |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| User credential exists                                                   | Select user-owned credential                                     |
| User miss, project/workspace/org allowed                                 | Try only ordered broader owner scopes                            |
| Workspace request with user/project scope in priority                    | Do not try narrower scopes                                       |
| Organization request with platform in priority but no explicit opt-in    | Deny platform fallback                                           |
| Platform fallback explicitly enabled and listed for owner                | Permit platform source                                           |
| Blank owner ID or malformed fallback transition                          | Fail closed                                                      |
| Credential lookup misses in tenant A while credential exists in tenant B | No cross-tenant result                                           |
| Audit                                                                    | Owner, attempted and blocked scopes recorded; no secret material |

## Production configuration

No production environment variables or tenant credentials were changed. If a deployment intentionally needs shared platform credentials, configure `CREDENTIAL_FALLBACK_POLICY_JSON` explicitly for the approved owner scopes. Otherwise retain the safe default, which disables platform fallback.

## Publication and CI

Pending final full-workspace validation, publication to `main`, and hosted CI verification. Update this section and the roadmap/handoff only after the final CI run succeeds.
