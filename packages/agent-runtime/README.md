# @ai-gateway/agent-runtime

Bounded execution engine for versioned agent tasks. This package is the
runtime counterpart to the declarative agent registry and DAG planning
primitives; it does not own prompts, business knowledge or tool
implementations.

## Runtime contract

- Revalidates the authenticated principal against plan tenant, workspace and
  requester identity before any dispatch.
- Resolves every agent ID to the exact active manifest version.
- Rejects requested capabilities absent from the manifest.
- Calls the Control Plane authorizer immediately before each task. Gateway Server and Vercel configuration accept versioned `AGENT_TASK_ACCESS_POLICIES_JSON` / `AGENT_TASK_POLICY_VERSION` rules. The
  `StaticAgentTaskAuthorizer` supplies exact organization/workspace/principal/
  agent/version grants and defaults to deny. A host may inject a live policy
  authorizer; planner-provided capabilities are never grants.
- Dispatches through an injected RuntimeOS execution adapter. The adapter
  must use the shared governed execution path and honor the supplied abort
  signal; this package does not implement a second provider execution engine.
- Enforces task timeout, plan deadline, concurrency, dependency readiness,
  aggregate actual spend and per-task cost/token ceilings.
- Passes only direct successful dependency output references to each task;
  the execution adapter can resolve only those references from the current
  run-scoped output store.
- Records immutable task terminal outcomes and a trace/correlation envelope.
  Failed dependencies cause explicit skips; required task failure prevents
  further dispatch. Optional failures do not stop independent work.

## Cancellation boundary

Cancellation is cooperative at the executor adapter boundary. The runtime
aborts the task signal on timeout, plan deadline or caller cancellation and
does not treat a callback that ignores AbortSignal as successfully cancelled.
Provider-level interruption must be supplied by the RuntimeOS adapter; this
package never claims that Promise racing can terminate an uncooperative
provider request.

## Durable runs, checkpoints and recovery

- `AgentRunStore` persists a versioned plan, tenant/workspace/principal
  identity, trace context, task states, successful task outputs, spend totals
  and monotonic checkpoint revision.
- `InMemoryAgentRunStore` is a development/test adapter. Production hosts
  should inject `PostgresAgentRunStore` with a PostgreSQL query executor and
  apply `migrations/001_agent_run_checkpoints.sql`.
- Every checkpoint update uses compare-and-swap revision checks. Run lookup
  and idempotency keys are scoped to tenant, workspace and principal.
- `run(..., { idempotencyKey })` returns the existing terminal result for a
  repeated scoped key and rejects a duplicate while it is still running.
  `resume(runId, principal)` rehydrates successful dependency outputs and
  continues eligible pending tasks.
- A task interrupted while running is only replayed when the host explicitly
  sets `executorSupportsIdempotency: true`. The stable
  `context.idempotencyKey` (`runId:taskId`) must be propagated to the
  downstream side-effecting system. Otherwise an interrupted task is marked
  `RUN_INTERRUPTED_OUTCOME_UNKNOWN` and is never automatically repeated.
- The store is not a claim of exactly-once external side effects. A durable
  checkpoint protects orchestration state; downstream idempotency and
  authoritative policy/audit services remain host responsibilities.
