# R-05 — Complete action/resource RBAC: implementation process

**Updated:** 2027-01-01  
**Repository:** `SaurabhT2/RuntimeOS`  
**Requirement:** Complete action/resource role-based access control.  
**Normative decisions:** ADR-0030 and ADR-0036.  
**Status:** VERIFIED — full local repository validation and GitHub Actions run #340 passed, including PostgreSQL-backed identity integration. The separate live gateway health smoke remains blocked by missing `REDIS_URL` in the Vercel project environment (R-03/R-08 deployment configuration, not R-05).

## 1. Initial audit and actual gap

The repository already had durable principals, role grants, permission grants and an `AuthMiddleware.authorize` method. That method only recognized `inference.execute`, however, and its role checks were not a complete action/resource matrix. It did not distinguish organization, workspace, project, credential, key, policy, usage, audit and principal resources. It also did not require application principals to hold the separate internal `credential.resolve` capability before the execution path could resolve provider credentials.

The durable principal-grant table already represented role grants and named permission grants with organization/workspace/project scope and expiry. R-05 therefore required a complete evaluator and enforcement wiring, not another identity store or a new permission persistence mechanism.

## 2. Implemented design

### Central authorization evaluator

Added `AuthorizationService` in `packages/middleware/src/authorization.ts` and exported the action/resource types from the middleware package. The evaluator is default-deny and requires:

- a known action and its declared resource type;
- a valid organization/workspace/project hierarchy;
- resource scope contained by the authenticated grant;
- action-specific downward inheritance;
- an authorized human role or an explicit application permission;
- exact owner-principal matching for `execution.read_own` and `usage.read_own`.

The supported action set is:

- `inference.execute`, `execution.read_own`, `usage.read_own`;
- `usage.read_organization`, `usage.read_workspace`;
- `policy.manage_organization`, `policy.manage_workspace`, `project.manage`;
- `gateway_key.manage_organization`, `gateway_key.manage_workspace`;
- `credential.resolve`, `credential.manage_organization`, `credential.manage_workspace`, `credential.manage`;
- `audit.read_organization`, `audit.read_workspace`, `principal.manage`.

Unknown actions, resource/action mismatches, malformed scope, missing roles, absent permissions, expired/disabled identity (rejected during authentication), cross-organization/workspace/project requests, owner mismatches and ambiguous identity are denied with a non-enumerating `FORBIDDEN` response.

### Human role matrix

- `org_admin`: organization administration and explicitly inheritable descendant actions; no platform-operator authority.
- `workspace_admin`: inference execution, workspace usage/policy/credential/key/audit operations and project configuration within the assigned workspace; no organization administration.
- `member`: inference execution within assigned workspace/project and own execution/usage reads. Project configuration remains denied unless a separate explicit permission is granted.

A narrow project grant cannot authorize a parent or sibling. Organization/workspace inheritance is defined per action rather than inferred from the role name.

### Application principal rules

Application principals never inherit human roles. Each action must be explicitly granted at the exact authenticated organization/workspace/project scope. A narrower or broader grant does not silently authorize another resource scope. `*_own` operations require the resource owner to equal the authenticated principal ID; application request bodies cannot assert a human `userId`.

Application inference execution requires both `inference.execute` and `credential.resolve`. The latter is checked before provider credential lookup and permits RuntimeOS to resolve eligible credentials without exposing secret material. Credential/key/policy/principal/audit administration remains denied unless a separate explicit permission is provisioned.

### Runtime enforcement and audit signal

`AuthMiddleware.authorizeResource` is the typed action/resource entry point. `authorizeExecution` applies the complete inference capability set. The middleware pipeline, streaming route and pipeline-execution route all use this common method before provider execution. The normal non-streaming execute route is covered through `MiddlewarePipeline`.

Denials emit a redacted structured security log and metric. The denial signal contains only action, resource type, principal type, masked key identifier and a fixed policy-denied reason; resource IDs, user IDs and secrets are not emitted.

## 3. Validation strategy

Focused validation includes:

1. Table-driven tests for every supported action against each human role.
2. Table-driven application grant tests for every action/resource pair, including missing grants and exact-scope enforcement.
3. Negative tests for unknown actions, resource/action mismatch, malformed ancestry, cross-organization/workspace/project scope, sibling/parent access and user impersonation.
4. Ownership tests for user/application `*_own` permissions.
5. Durable authentication-to-authorization tests proving persisted application grants populate the context and the complete execution check uses them.
6. Pipeline test proving missing `credential.resolve` denies before downstream execution.
7. Route tests for non-streaming, streaming and pipeline execution paths.
8. Middleware lint, test and TypeScript build; gateway-runtime build and route tests; then full repository format, graph, build, lint, typecheck and test CI.

Local middleware validation reported 112 passed and 2 skipped; local gateway-server validation reported 42 passed and 5 skipped because PostgreSQL was unavailable. GitHub Actions run #340 executed the service-backed suite: middleware 114 passed, gateway-server 47 passed (including all 3 PostgreSQL-backed identity-store integration tests), and gateway-runtime 120 passed. No test skips were reported in those suites.

## 4. Files changed for R-05

- `packages/middleware/src/authorization.ts`
- `packages/middleware/src/auth.ts`
- `packages/middleware/src/types.ts`
- `packages/middleware/src/index.ts`
- `packages/middleware/src/pipeline.ts`
- `packages/middleware/test/authorization.test.ts`
- `packages/middleware/test/auth.test.ts`
- `packages/middleware/test/durable-auth.test.ts`
- `packages/middleware/test/pipeline.test.ts`
- `packages/middleware/README.md`
- `apps/gateway-server/test/identity-store.integration.test.ts`
- `packages/gateway-runtime/src/http/routes/execute-stream.ts`
- `packages/gateway-runtime/src/http/routes/execute-pipeline.ts`
- `packages/gateway-runtime/test/http/routes/execute-stream-cancellation.test.ts`

## 5. Scope boundary

R-05 completes the authorization evaluator and enforcement for currently exposed protected routes. It does not add management APIs that the product does not yet expose. Those future routes must call `authorizeResource` with an explicit action and resource type before reading or mutating protected resources. R-06 separately validates exhaustive cross-route application/tenant isolation, including credential and usage paths.

## 6. Local validation evidence

- Middleware lint: passed.
- Middleware tests: 111 passed, 2 skipped (Redis shared-state integration tests).
- Middleware TypeScript build: passed.
- Gateway-runtime focused route tests: passed after updating the streaming cancellation test double to the explicit execution authorization contract.
- Gateway-runtime full test suite and TypeScript build: passed after the final `authorizeExecution` wiring.
- Gateway-server suite: 42 passed, 5 skipped because PostgreSQL-backed integration services are unavailable in this local workspace.
- Full repository command `pnpm format:check && pnpm graph:check:ci && pnpm build && pnpm lint && pnpm typecheck && pnpm test`: passed. Dependency graph check covered 454 modules and 916 dependencies with no violations.
- Initial full gateway-runtime run exposed a timeout in the streaming cancellation test. Root cause was the test double implementing the old `authorize` method while the route now calls `authorizeExecution`; the test double was updated and the full gateway-runtime suite subsequently passed.
- **Implementation commit:** `39c27eab749073bb31ba1aaa4a63a743b71a7fc4`; **latest main commit:** `42e270278344166d0401104fa63f554d264cbd74`.
- **GitHub Actions:** run [#340](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53094547641) succeeded. Format, build, migration steps, dependency graph, lint, typecheck, full test-with-coverage and coverage upload all passed. Gateway-server CI executed 47 tests including all 3 PostgreSQL-backed identity-store integration tests; middleware passed 114 tests; gateway-runtime passed 120 tests.
- **Vercel production builds:** `runtime-os-runtime-studio` and `runtime-os-gateway` both report SUCCESS for the latest main commit.
- **Separate live deployment blocker (not R-05):** gateway `GET /v1/health` returned HTTP 500 during bootstrap. The Vercel gateway project has no project-level `REDIS_URL`, and `loadVercelConfigFromEnv` explicitly rejects production startup without it. This is an R-03/R-08 deployment configuration dependency; no Redis URL was invented or added. Production request-path smoke remains blocked until the existing Redis service is configured.
- Service-backed R-05 validation is now complete; the requirement is VERIFIED. The live-health configuration issue remains separately tracked and does not change the RBAC test result.
