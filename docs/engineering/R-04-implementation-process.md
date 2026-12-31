# R-04 — Application/service identity: implementation process

**Updated:** 2026-12-31  
**Repository:** `SaurabhT2/RuntimeOS`  
**Requirement:** Application/service identity — service principals with immutable IDs, lifecycle and scoped credentials.  
**Status:** VERIFIED — repository-level acceptance passed in GitHub Actions run #328.

## 1. Initial audit and actual gap

R-04 was not a greenfield identity-store task. The repository already contained `PostgresIdentityStore` and migration `001_principals_and_gateway_keys.sql`, but the store was disconnected from the active authentication path. `AuthMiddleware` still authenticated only the startup-configured `apiKeys` map, and `bootstrap()` did not receive a durable identity dependency. The store's existence and SQL-mock unit tests therefore did not prove that service identities could authenticate real gateway requests.

The acceptance target was to connect the durable identity model to every execution host and route, preserve explicit tenant scope, provide a safe operator provisioning/rotation path, and prove lifecycle behavior against PostgreSQL rather than only mocks.

## 2. Implemented design

### Principal and grant identity

- Principal IDs are database-generated UUIDs. Migration `002_principal_lifecycle_guards.sql` prevents updates to both `principal_id` and `principal_type`.
- User and application principals remain distinct. Application principals cannot receive human role grants; they require explicit permission grants.
- Grants are scoped to organization and optionally workspace/project. Project grants require a workspace. Grants support expiry and soft revocation (`revoked_at`, `revoked_by`).
- Principal lifecycle supports enable/disable. Disabled principals cannot authenticate or receive new keys.

### Credential lifecycle and storage

- Gateway credentials use the `rtos_<uuid>.<random-secret>` format. The secret is generated from 32 random bytes and returned only once at issuance.
- PostgreSQL stores an HMAC-SHA-256 verifier keyed by `GATEWAY_IDENTITY_PEPPER`, not the raw key. Production requires a pepper of at least 32 UTF-8 bytes.
- Credentials are audience-bound, expiring, individually revocable and tracked with `last_used_at`.
- Multiple active keys may coexist for zero-downtime rotation: issue a replacement, deploy it to the client, verify, then revoke the old key.
- Grant revocation, key revocation and principal disablement are read from PostgreSQL on each authentication. No process-local identity cache can keep a revoked credential valid on another instance.

### Runtime authentication wiring

- `AuthMiddleware.authenticateAsync()` uses the durable store whenever injected. It does not fall back to environment-configured keys if the durable store rejects a key.
- The request tenant is only an assertion used to select one unambiguous grant. It cannot create or widen a grant. No match or multiple distinct matching scopes fails closed.
- The resulting `AuthContext` carries the stable principal ID/type, actual key ID, selected tenant scope and explicit permissions. Application principals have no synthetic human `userId` and must hold `inference.execute` to invoke the current inference operation.
- The regular execution middleware pipeline, streaming execution route and pipeline execution route now await durable authentication.
- `gateway-server` and `vercel-adapter` both inject the same PostgreSQL identity-store implementation through `gateway-runtime` bootstrap. Both fail startup/bootstrap if the durable identity tables are missing.

### Production configuration and operator path

- `IDENTITY_STORE_STORAGE` defaults to `postgres` in production and `bootstrap` outside production.
- Production requires `DATABASE_URL` and `GATEWAY_IDENTITY_PEPPER`; `GATEWAY_API_KEYS_JSON` is rejected in PostgreSQL identity mode. Environment key maps remain local/test bootstrap only.
- Explicit migration command: `pnpm --filter @ai-gateway/gateway-server migrate:identities`.
- Operator command: `pnpm --filter @ai-gateway/gateway-server identity:admin`.
- `identity:admin` supports `create-application`, `issue-key`, `grant-permission`, `revoke-key`, `revoke-grant` and `set-enabled`. Raw API keys are printed only on create/issue and must be captured by the operator as a one-time secret.

## 3. Validation strategy

Do not close R-04 based on SQL-mock tests alone. The acceptance proof must include:

1. Unit tests for durable authentication, strict grant selection, no legacy fallback and explicit application permission checks.
2. A middleware-pipeline test proving the actual pipeline calls durable authentication and passes the principal identity downstream.
3. PostgreSQL integration tests against the CI PostgreSQL 16 service, after the identity migrations have run. The tests use two store instances against the same database to prove cross-instance revocation/disable behavior.
4. Evidence for immutable principal IDs, one-way key verifier persistence, audience, last-used tracking, key overlap, expiry, revocation, grant revocation and principal enable/disable.
5. Full repository format, dependency graph, build, lint, typecheck and coverage CI. Inspect the integration test output and verify it executed rather than skipped.

## 4. Files changed for R-04

- `packages/middleware/src/identity-store.ts`
- `packages/middleware/src/auth.ts`
- `packages/middleware/src/types.ts`
- `packages/middleware/src/pipeline.ts`
- `packages/middleware/src/index.ts`
- `packages/middleware/migrations/002_principal_lifecycle_guards.sql`
- `packages/middleware/test/durable-auth.test.ts`
- `packages/middleware/test/pipeline.test.ts`
- `apps/gateway-server/src/index.ts`
- `apps/gateway-server/src/server-config.ts`
- `apps/gateway-server/src/migrate-identities.ts`
- `apps/gateway-server/src/manage-identity.ts`
- `apps/gateway-server/test/identity-store.integration.test.ts`
- `apps/gateway-server/test/server-config.test.ts`
- `apps/vercel-adapter/src/runtime.ts`
- `apps/vercel-adapter/src/vercel-config.ts`
- `apps/vercel-adapter/package.json` and lockfile
- `.github/workflows/ci.yml`
- `packages/gateway-runtime/src/bootstrap.ts`

## 5. Reusable execution sequence for future requirements

1. Read the requirement row, related ADRs and current code before changing anything.
2. Distinguish an existing but unwired abstraction from a missing implementation. Trace the real request path from host composition root through bootstrap, middleware and routes.
3. Trace secrets and lifecycle state end-to-end. Verify where raw material is generated, stored, loaded, revoked and observed by multiple instances.
4. Add database invariants in migrations, not only application-level checks, for properties such as immutable identity and principal-type constraints.
5. Wire every host that constructs the shared runtime. Keep shared business behavior in the common package and database connection ownership in host composition roots.
6. Fail closed in production; do not silently fall back to local maps when durable identity is unavailable.
7. Test the real database and cross-instance behavior. Use unit mocks only for fast branch coverage, never as a substitute for service-backed acceptance.
8. Run focused tests, then full repository CI. Read test counts and skip reasons.
9. Publish the exact tested commit to `main`, record the CI run and test counts, and update this note plus the roadmap.

## 6. Scope boundary

R-04 establishes stable principals, scoped grants and durable credentials. It does not claim completion of the full action/resource authorization matrix, delegation model or cross-tenant policy suite; those remain in the dependent R-05/R-06 work. Application execution currently requires the explicit `inference.execute` permission. Do not describe this as completion of all RBAC.

## 7. CI evidence

The final evidence is recorded below. Do not remove the distinction between repository-level CI acceptance and a production rollout.


## 8. Final CI evidence — 2026-12-31

<badge>VERIFIED — repository acceptance</badge>

- **Final tested main commit:** `b70afede9eb8f32757be31237849d6f74fb97e7e`
- **GitHub Actions:** [Run #328 / ID 53018478444](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53018478444) — completed successfully against the exact commit above.
- **Pipeline:** dependency installation, format check, build, model-registry migration, legacy credential-store schema seeding, durable credential migration, durable principal/gateway-credential migration, dependency graph check, lint, typecheck, test with coverage and coverage artifact upload all passed.
- **PostgreSQL acceptance:** `apps/gateway-server/test/identity-store.integration.test.ts` executed **3/3 tests** against the CI PostgreSQL service. This is real database evidence, not a skipped test or SQL mock.
- **Redis regression evidence:** middleware shared-state tests **2/2 passed**; reliability shared-state tests **4/4 passed**.
- **Unrelated skips:** three tests in the separate conformance suite remain skipped. Do not describe the entire repository run as zero-skips.

### CI defect found and corrected

The first R-04 CI run exposed an actual PostgreSQL parameter-inference error in the grant-creation query: nullable role/permission parameters were used in `IS NULL` predicates without explicit types. The query now casts these values to `text`. The corrected query was re-run through the full CI pipeline; run #328 passed.

### Production rollout boundary

Repository acceptance is closed. This CI run does not claim that production principals or credentials were provisioned. Before a production rollout, operators must configure `DATABASE_URL`, a high-entropy `GATEWAY_IDENTITY_PEPPER` and the intended audience, apply the identity migrations, then use the documented `identity:admin` commands to create principals, grants and credentials. Raw API keys must be stored securely at issuance and must not be committed or logged. The current identity migration uses the database's configured search path; before deploying into a shared database, explicitly reconcile `runtimeos` schema ownership and dedicated database-role grants.
