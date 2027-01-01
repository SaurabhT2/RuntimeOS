# R-21 — Credential Ownership and Fallback Policy

**Status:** VERIFIED — published on `main`; full GitHub Actions CI passed on the final commit.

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

## Publication and CI — VERIFIED

- **Published branch:** `main` (direct-main workflow; no feature branch or PR).
- **Final tested/published commit:** `c470009eb8a9e9fa747b8e982b67d6e054bc6af6`.
- **GitHub Actions:** [Run #417 / ID 53164971319](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53164971319) completed successfully against that exact commit.
- All workflow steps passed: frozen dependency install, format check, workspace build, model-registry/configuration/credential/identity migrations, Vault Transit service setup, dependency graph, lint, typecheck, full test-with-coverage, live Vault Transit verification and coverage artifact upload.
- Focused CI evidence: Credential Resolver **195 passed / 1 skipped**; Gateway Runtime **136/136 passed**; Gateway Server **56/56 passed**; Vercel Adapter **30/30 passed**. The one Credential Resolver skip is an existing optional conformance/failure-injection scenario, not an R-21 acceptance test.
- The dedicated Vault Transit command reports 1 passed / 21 filtered tests; this is expected filtering, not a suite-wide skip.
- R-21 acceptance is covered by the owner hierarchy, monotonic fallback, invalid-owner/policy rejection, default platform-deny and explicit platform opt-in tests, plus runtime/audit integration tests. CI logs show policy-blocked and selected-scope trace detail without credential key/reference values.
- No production credential, policy environment variable, database or deployment was changed. Shared platform fallback remains disabled unless explicitly configured.
- **Closure:** R-21 is `VERIFIED` (100% implementation / 100% validation) for repository-level acceptance. This does not claim that a production tenant has opted into platform fallback or that production deployment configuration was changed. Update this section and the roadmap/handoff only after the final CI run succeeds.
