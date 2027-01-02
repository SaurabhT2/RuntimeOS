# R-38 — Durable agent runs, checkpoints and recovery

**Status:** Complete — implementation published to `main`; exact-SHA CI run #518 passed on 2027-01-02.

## Architecture

R-38 adds a versioned `AgentRunStore` contract to `@ai-gateway/agent-runtime`.
The PostgreSQL adapter stores the immutable plan, authenticated tenant /
workspace / principal scope, trace context, task states, successful task
results and dependency outputs, aggregate usage, idempotency key and monotonic
revision. Checkpoint writes use compare-and-swap so concurrent recovery
attempts cannot silently overwrite one another.

`InMemoryAgentRunStore` is a development/test adapter.
`PostgresAgentRunStore` is the durable adapter and requires
`migrations/001_agent_run_checkpoints.sql`. The gateway-server and Vercel
composition roots inject the PostgreSQL adapter whenever they construct a
PostgreSQL pool; both fail startup if the R-38 table is missing. The migration
is explicit and is never applied during normal startup:

```sh
pnpm --filter @ai-gateway/gateway-server migrate:agent-runs
```

## Recovery and idempotency

- `run(..., { idempotencyKey })` creates one run per tenant/workspace/principal
  and key. Reuse with a different plan is rejected; reuse while running is
  rejected; reuse after terminal completion returns the stored result.
- `resume(runId, principal)` requires the same tenant, workspace and principal.
  Successful task results are rehydrated so downstream tasks receive only
  their direct successful dependency outputs.
- Pending tasks continue from their durable state.
- A task found in `running` state after restart has an uncertain external
  outcome. It is replayed only when the host explicitly declares
  `executorSupportsIdempotency: true`; the stable `context.idempotencyKey`
  must be propagated to the downstream side-effecting system. Otherwise the
  task is terminally marked `RUN_INTERRUPTED_OUTCOME_UNKNOWN` and is not
  automatically repeated.
- Compare-and-swap revision checks ensure only one recovery attempt can
  advance a checkpoint at a time.

This is at-least-once orchestration with downstream idempotency, not a claim
of exactly-once external side effects. Provider interruption, downstream
idempotency, database backup/retention and encryption at rest remain host and
infrastructure responsibilities. No automatic replay is enabled for the
default provider executor.

## Validation record

GitHub Actions [CI run #518](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53334357620)
passed on `main` commit
`b84ecda39562f194a7429b52d89e3c3fc82e3e23`. The
`@ai-gateway/agent-runtime` coverage run passed both focused test files:
4 store tests and 26 runtime tests (30 total). Coverage reports were uploaded.

The same CI run passed formatting, build, lint, typecheck, dependency graph,
all configured database migration steps including
`001_agent_run_checkpoints.sql`, hardened container build and non-root /
pinned runtime checks, production Compose profile validation, container
startup smoke test, and live Vault Transit integration.

This validates the implementation and its CI integration. Production database
backup/retention, encryption-at-rest configuration, and downstream idempotency
remain host/infrastructure responsibilities; interrupted side effects are not
claimed to be exactly-once.
