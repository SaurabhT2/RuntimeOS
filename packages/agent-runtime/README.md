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

## Persistence

Run records are immutable process results in this increment. Durable run
storage, restart recovery and checkpoint/resume remain R-38 scope. A production
host requiring cross-process run lookup must inject a future durable store.
