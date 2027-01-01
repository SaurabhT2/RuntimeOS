# @ai-gateway/middleware

**Status:** implemented (EM-4). Auth, rate limiting, and response caching —
architecture §17's `A`–`D` request-lifecycle nodes, §20.4/§20.5.

## Public API

- `AuthMiddleware` — `authenticate(apiKey)` / `authenticateAsync(apiKey, requestedTenant)`:
  resolve an API key to a trusted `AuthContext`, or throw a non-retryable
  `GatewayError("CREDENTIAL_INVALID", ...)`. `authorizeResource(context, request)`
  enforces a typed action/resource request; `authorizeExecution(context, tenant)`
  checks inference execution and, for application principals, credential resolution.
- `RateLimitMiddleware` — `check(tenant)` / `checkOrThrow(tenant)`: a
  continuously-refilling token bucket keyed by tenant scope. Throws a
  retryable `GatewayError("RATE_LIMITED", ...)` once exhausted.
- `CacheMiddleware` — `get(req, auth?)` / `set(req, response, auth?)` /
  `clear()`: a TTL'd response cache keyed by tenant scope and authenticated
  principal identity + request content. Tenant scope can be relaxed only by
  deployment configuration; principal isolation is always retained. Durable
  principal IDs remain stable across API-key rotation. Never caches a streaming
  request.
- `MiddlewarePipeline` — `run(req, apiKey, downstream)`: composes the three
  above in architecture §17's order (auth → rate limit → cache-check →
  `downstream` → cache-store), where `downstream` is a generic
  `(req, auth) => Promise<ExecuteResponse>` function — see Engineering
  Decision 1.

## Authorization and Scope Verification

The middleware now implements the accepted ADR-0030/ADR-0036 default-deny
resource/action authorization model. `AuthorizationService` evaluates every
request against the authenticated principal, action, resource type, and
organization/workspace/project/user scope. `AuthMiddleware.authorize` is the
compatibility entry point; `authorizeResource` accepts the explicit
`AuthorizationRequest` contract.

- Unknown actions, action/resource mismatches, malformed resource scopes,
  missing roles, missing application permissions, ownership mismatches, and
  cross-scope requests are denied with a non-enumerating `FORBIDDEN` response.
- Human roles implement the ADR matrix for `org_admin`, `workspace_admin`,
  and `member`. A narrower project grant cannot authorize its parent or sibling.
  Organization/workspace inheritance is action-specific, never implicit.
- Application principals do not inherit human roles. They require explicit
  action permissions at the exact authenticated grant scope. Inference
  execution requires both `inference.execute` and `credential.resolve` before
  any provider credential lookup. `credential.resolve` is an execution
  capability and does not expose credential material.
- `*_own` access requires an authenticated principal identity and an exact
  owner-principal match. Caller-supplied `userId` is not delegation evidence.
- Authorization denials emit a redacted security log and metric; tenant/resource
  identifiers and secrets are excluded from the event fields.
- The currently exposed execution, streaming, and pipeline routes authorize
  the complete inference capability set before invoking the execution path.
  Future protected routes must declare an action/resource pair before route
  registration.

The complete role and application-permission matrix is exercised in
`test/authorization.test.ts`; the authentication boundary and redacted denial
signal are covered in `test/auth.test.ts`.

## Design notes / Engineering Decisions

1. **No dependency edge onto `orchestrator`, in either direction.**
   architecture §4.1's `DEPENDENCY_TABLE` gives `middleware` exactly
   `config`, `telemetry`, `core-contracts`, and gives `orchestrator` no
   edge onto `middleware` either. `MiddlewarePipeline.run`'s `downstream`
   parameter is therefore a generic, structurally-typed function rather
   than an `ExecutionOrchestrator` import — wiring a real
   `orchestrator.execute` (bound) into a real `MiddlewarePipeline` is
   `apps/gateway-server/src/bootstrap.ts`'s job (EM-5), the same
   composition-root pattern `orchestrator`'s own `ProviderAdapterRegistry`
   uses one layer down (ADR-0008).

2. **API keys, rate-limit thresholds, and cache TTL are constructor
   options, not `@ai-gateway/config` fields — ADR-0009.** `GatewayConfig`
   (frozen EM-1) has no section for any of the three. Each middleware
   class takes documented defaults as constructor options instead
   (mirroring `policy-engine`'s analogous ADR-0006 workaround) — a future
   composition root can populate the same options from an extended config
   schema without this package's public API changing.

3. **`CREDENTIAL_INVALID` for gateway-auth failure, not a new error code.**
   `core-contracts`' `GatewayErrorCode` union has no dedicated
   `UNAUTHORIZED`/`FORBIDDEN` code (adding one would be a frozen
   `core-contracts` schema change, out of scope — see ADR-0001's
   versioning-discipline note on that package). `CREDENTIAL_INVALID` is
   the closest existing fit for "the caller's credential to _this
   gateway_ did not check out," distinguished by context from
   `credential-resolver`'s own `CREDENTIAL_NOT_FOUND`/`CREDENTIAL_INVALID`
   (a _provider_ credential failing to resolve, a different layer
   entirely).

4. **Rate limiting is keyed by tenant scope (`organizationId:workspaceId`),
   not by API key.** architecture §20.4's own framing ("one workspace's
   burst cannot starve another's quota") is about workspaces, not
   individual keys — two API keys issued to the same workspace
   intentionally share one bucket.

5. **The cache key excludes `requestId`/`correlationId`/`preferences`.**
   Correlation fields are caller bookkeeping, not part of what makes two
   requests "the same" for caching purposes; `preferences.prioritize`
   (architecture §10.3's soft weighting hint) does not change what a
   _correct_ answer looks like, only how a provider is selected, so two
   requests differing only in `preferences` still share a cache entry.

6. **In-memory-only rate limiter and cache.** Correct for a single gateway
   instance; a multi-instance deployment needs a shared backend (Redis
   token bucket, etc.). Not built here — nothing in the Blueprint's EM-4
   feature list names a distributed backend, and building one without a
   named requirement is the scope creep this milestone's brief warns
   against. See Deferred Work.

## Testing Strategy

- `auth.test.ts`: valid/unknown/missing-key resolution, key masking
  (`keyId` never contains the raw key), short-key edge case.
- `rate-limit.test.ts`: window exhaustion, per-tenant-scope isolation,
  continuous refill over time, workspace-vs-organization-only scoping,
  `checkOrThrow`'s `RATE_LIMITED` error shape.
- `cache.test.ts`: hit/miss, content-sensitivity, tenant isolation (default
  on, opt-out via `includeTenantInKey: false`), TTL expiry, streaming
  requests never cached, `clear()`, correlation-field-insensitivity.
- `pipeline.test.ts`: the full `run()` composition — downstream call/skip
  in every branch (auth failure, rate-limit failure, cache hit, cache
  miss-then-store), `AuthContext` propagation to `downstream`, streaming
  requests bypassing the cache every time.
- **Coverage** (`vitest run --coverage`, this package): statements 100%,
  branches 98.2%, functions 100%, lines 100%.

## Deferred Work

- A distributed rate-limit/cache backend (Redis or equivalent) for
  multi-instance deployments.
- The RBAC policy-check step consuming `AuthContext.role` (architecture
  §20.5) — not a named EM-4 deliverable; `AuthContext.role` is produced
  and available today for whichever future milestone adds it.
- `AuthKeyStore` (ADR-0009, Option B) — a pluggable, potentially
  database-backed replacement for the constructor-`Map` key list.

## Dependencies

- `@ai-gateway/core-contracts`
- `@ai-gateway/config`
- `@ai-gateway/telemetry`

## Architecture reference

§17 (request lifecycle, nodes A–D), §20.4 (rate limiting / caching),
§20.5 (RBAC / `AuthMiddleware`)
