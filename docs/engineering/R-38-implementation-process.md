# R-38 — Durable agent runs, checkpoints and recovery

**Status:** Implementation published to `main`; exact-SHA CI validation pending.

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

## Validation plan

Focused tests cover store creation and scoped lookup, idempotency collisions,
optimistic concurrency, durable checkpoint writes, completed-run replay,
dependency-output rehydration, interrupted-task recovery with and without
executor idempotency, and tenant/principal isolation. Full workspace CI is the
release gate.
