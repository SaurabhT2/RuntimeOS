# R-08 — Runtime configuration control

## Requirement and closure boundary

R-08 requires validated, versioned and auditable runtime configuration; safe activation and rollback; consistent production sourcing across gateway hosts; and no insecure production fallback.

## Implemented architecture

- `PostgresVersionedConfigStore` is the authoritative production `ConfigSource` for both `apps/gateway-server` and `apps/vercel-adapter` through the shared `gateway-runtime` bootstrap override.
- Candidate payloads are validated with `gatewayConfigSchema` before they are persisted. Invalid candidates never receive a version.
- Version rows are append-only. PostgreSQL triggers reject updates and deletes to both version and audit-event history.
- Activation and rollback run as one PostgreSQL statement under a per-config-key advisory transaction lock. The statement updates the active pointer and appends an event with actor, summary, previous version and target version atomically.
- Unknown versions and blank actor/summary metadata are rejected.
- Both production composition roots require PostgreSQL configuration storage and fail before serving traffic if the migration/event schema or an operator-approved active version is missing. They do not fall back to a file or process defaults.
- Candidate publication does not activate the candidate. Activation and rollback are separate, explicitly attributed operations.
- Running gateway instances load the active version at bootstrap. After activation or rollback, operators must perform a controlled rolling restart/redeployment so every instance converges on the new active version. The active pointer is durable and shared; an existing process is not silently hot-switched mid-flight.

## Migrations and operator workflow

Apply the migrations explicitly; normal gateway startup does not mutate schema:

```sh
pnpm --filter @ai-gateway/gateway-server migrate:runtime-config
```

Provision the first version explicitly:

```sh
pnpm --filter @ai-gateway/gateway-server runtime-config:admin seed-default --actor deploy-operator --summary "initial approved baseline"
```

Inspect versions and the audit trail:

```sh
pnpm --filter @ai-gateway/gateway-server runtime-config:admin list
```

Publish a complete JSON candidate without activating it:

```sh
pnpm --filter @ai-gateway/gateway-server runtime-config:admin publish ./gateway-config.json --actor deploy-operator --summary "candidate routing policy"
```

Activate or roll back to a numeric version, always with actor and summary:

```sh
pnpm --filter @ai-gateway/gateway-server runtime-config:admin activate 2 --actor deploy-operator --summary "approved staged rollout"
pnpm --filter @ai-gateway/gateway-server runtime-config:admin rollback 1 --actor incident-commander --summary "rollback after observed regression"
```

`GATEWAY_CONFIG_STORAGE` accepts `postgres`, `file`, or `defaults` outside production. Production defaults to and requires `postgres`. `GATEWAY_CONFIG_KEY` defaults to `gateway`; `GATEWAY_CONFIG_POLL_INTERVAL_MS` defaults to `1000` and must be a positive integer. `GATEWAY_CONFIG_PATH` is only valid with `file` storage.

## Validation

The following local checks passed on the R-08 working tree:

- `pnpm format:check`
- `pnpm graph:check:ci` — 458 modules / 928 dependencies, no dependency violations
- `pnpm build`
- `pnpm lint` (one pre-existing warning in `apps/runtime-studio/src/studio-config.ts` about an unused eslint-disable; no lint errors)
- `pnpm typecheck`
- `@ai-gateway/config` tests — 50 passed
- `@ai-gateway/gateway-server` tests — 43 passed, 7 PostgreSQL-dependent tests skipped locally
- `@ai-gateway/vercel-adapter` tests — 26 passed

The local environment has no `DATABASE_URL`, PostgreSQL client/server, or Redis server. Therefore the PostgreSQL migration and `runtime-config.integration.test.ts` were not executed locally. The root `pnpm test:coverage` command also encountered the existing reliability package's 90% function-coverage threshold while its Redis-backed tests were skipped locally (86.36% functions). CI has PostgreSQL and Redis services and must execute the service-backed R-08 integration tests before the requirement is marked `VERIFIED`.

## Remaining verification gate

- Confirm CI applies migrations `001_versioned_runtime_config` and `002_runtime_config_events` successfully.
- Confirm the PostgreSQL integration test executes (not skips) and verifies cross-instance reads, activation, rollback, actor-attributed audit history, and immutable history triggers.
- Confirm the full CI workflow passes on the exact commit intended for `main`.
- Only then mark R-08 `VERIFIED`.
