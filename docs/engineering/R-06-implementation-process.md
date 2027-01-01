# R-06 — Tenant/application isolation: implementation process

**Updated:** 2027-01-01  
**Repository:** SaurabhT2/RuntimeOS  
**Requirement:** Organization/workspace/project/application/user scope binding and cross-tenant negative tests for execute, stream, pipeline, credentials and usage.  
**Normative baseline:** ADR-0030 and ADR-0036; R-05's central AuthorizationService is the only authorization policy evaluator.  
**Status:** VERIFIED — local validation and GitHub Actions run #345 passed, including Redis- and PostgreSQL-backed integration tests and the repository coverage gate.

## 1. Audit findings

The repository already bound request tenant assertions to the trusted authenticated tenant, rejected application principals asserting a human userId, enforced exact application permission grants, and protected credential reads through tenant-scoped storage plus independent resolver-layer checks. The execute, stream and pipeline routes all authenticate and authorize before provider execution.

The audit identified one concrete cross-application isolation defect in the response cache. Its key used tenant coordinates and request content but omitted authenticated principal identity. Two distinct application principals operating in the same organization/workspace/project with identical request content could therefore hit the same cached response. This violated the application boundary even though the authorization decision itself was correct.

The cache's previous tenant-key encoding also joined caller-controlled identifiers with a colon. Distinct tenant tuples containing colons could collide. Both defects are fixed below.

## 2. Implementation

### Principal-aware response cache

- CacheMiddleware.get and set accept the authenticated AuthContext; MiddlewarePipeline passes the exact context returned by authenticateAsync.
- Cache keys include tenant coordinates (unless the explicit deployment-level includeTenantInKey: false option is used) and always include principal identity.
- Durable identities use principalType + principalId, not API-key ID, so normal key rotation preserves the principal's cache namespace.
- Legacy key mappings use the key ID as their principal boundary.
- Tenant and principal tuples use structured JSON encoding, preventing delimiter-based tuple collisions.
- The explicit tenant-independent cache mode cannot disable application/principal separation.

### Trusted tenant binding and route enforcement

- resolveAuthenticatedTenant continues to treat body tenant fields as assertions only: supplied organization/workspace/project/user values must exactly match the authenticated context; omitted fields inherit the complete trusted context.
- Durable application principals cannot add a human userId; user-scoped resources require exact principal ownership.
- Non-streaming execute, streaming execute and pipeline execute all reject ungranted workspace, project and user assertions before downstream execution. Streaming rejects before SSE headers are opened; pipeline rejects before any step starts.
- All three routes continue to call R-05's common authorizeExecution entry point before provider execution. No duplicate authorization policy was introduced.

### Credential and usage isolation

- Application inference requires both explicit inference.execute and credential.resolve grants at the exact authenticated organization/workspace/project scope. Application principals do not inherit human roles or another application's grants.
- Credential storage filters by scope, provider and the full tenant key; the resolver independently verifies the returned row's relevant scope value. Negative tests cover organization, workspace, project and user credential scopes, including same-organization/different-workspace and same-project/different-user cases.
- Usage actions remain protected by the R-05 default-deny action/resource evaluator: usage.read_own requires exact owner identity; organization/workspace usage actions require their corresponding resource scope. Cross-scope role and application-grant denials are exercised in the authorization matrix.
- There is no public usage HTTP endpoint in the current gateway route table. No usage route was invented as part of R-06; any future usage endpoint must call authorizeResource before reading usage data.

## 3. Tests added or extended

- Cache tests prove application A cannot read application B's cached result in the same tenant, durable principal cache identity survives key rotation, and tenant identifiers containing delimiters cannot collide.
- Tenant binding tests cover organization, workspace, project and user assertion mismatches, trusted inheritance of omitted fields, and rejection of an application-supplied human user identity.
- Execute, stream and pipeline HTTP tests each exercise ungranted workspace, project and user scopes and verify 403/FORBIDDEN before downstream execution.
- Authorization tests prove application A's credential.resolve grant is not transferred to application B in the same tenant and retain the usage owner/scope matrix.
- Existing credential-resolver isolation tests exercise the full store -> scope resolver -> resolution chain -> resolver stack for all four tenant credential scopes.

## 4. Local validation

- pnpm format:check: passed.
- pnpm graph:check:ci: passed — 455 modules / 919 dependencies, no violations.
- pnpm build: passed.
- pnpm lint: passed.
- pnpm typecheck: passed.
- pnpm test: passed. Middleware: 122 passed / 2 Redis integration skips; gateway-runtime: 129 passed; credential-resolver: 185 passed; gateway-server: 42 passed / 5 PostgreSQL integration skips.
- Focused credential-resolver suite: 185/185 passed.
- Focused middleware suite: 122 passed / 2 Redis integration skips.
- Focused gateway-runtime suite: 129/129 passed.
- Local pnpm test:coverage did not close: the reliability package ran 44 tests and skipped 2 Redis-backed tests because no local Redis service was available; function coverage was 86.36% against its 90% threshold. This is an environment-dependent coverage gate, not a failed assertion. The CI run must prove the Redis-backed tests execute and the coverage threshold passes before R-06 can be marked VERIFIED.

## 5. Scope and operational boundaries

R-06 does not add an application credential storage scope: the approved credential model has user/project/workspace/organization/platform scopes. Application access to these tenant-owned credentials is gated by the application's exact-scope credential.resolve permission; credential material is not returned to the application. This preserves the current credential architecture rather than silently creating a new credential scope.

R-06 does not add a usage API because none is currently exposed. Usage authorization is tested at the central policy layer. The previous separate live gateway health blocker caused by missing Vercel REDIS_URL remains an R-03/R-08 deployment configuration issue and is not changed by this work.

## 6. Publication and final evidence

- **Main commit:** 4048f125de65f95f40616236d2bdd29a28ba871b.
- **GitHub Actions:** [run #345](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53098109959) succeeded end-to-end. Format, build, all migration steps, dependency graph, lint, typecheck, full test-with-coverage and coverage upload passed.
- **Service-backed test results:** middleware 124 passed (Redis integration executed); gateway-runtime 129 passed; gateway-server 47 passed (including all 3 PostgreSQL-backed identity-store integration tests); credential-resolver 185 passed; reliability 46 passed (Redis-backed coverage gate passed).
- **Vercel build checks:** runtime-os-gateway and runtime-os-runtime-studio both report SUCCESS for the tested main commit.
- R-06 is VERIFIED. The separate live gateway health configuration issue from missing REDIS_URL remains tracked under R-03/R-08; it is not an R-06 isolation failure.
