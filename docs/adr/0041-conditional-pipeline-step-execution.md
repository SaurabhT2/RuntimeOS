# ADR-0041: Declarative conditional pipeline step execution

- **Status:** Accepted
- **Date:** 2027-01-02
- **Decision owners:** RuntimeOS engineering
- **Related:** Architecture §41; ADR-0023 (pipeline max steps); ADR-0036
  (durable identity and governance)

## Context

R-35 requires multi-step pipelines to support conditional steps while
preserving the shared governed execution path. The existing pipeline
orchestrator is sequential and invokes the same
`ExecutionOrchestrator.execute()` used by single-request execution.
Conditional control flow must not introduce a second policy/budget path,
dynamic code evaluation, implicit parallelism, or unbounded graph
scheduling.

## Decision

1. Keep pipeline execution sequential. Each step may declare an optional
   `when` predicate referencing an earlier step's successful response.
2. The predicate is a JSON-safe data contract:
   - `sourceStepId` identifies an earlier step.
   - `path` is an array rooted at `output.text` or `output.json`.
   - A step ID must be unique and cannot be `__proto__`, `prototype` or
     `constructor`; these reserved object-property names are rejected at
     the HTTP boundary.
   - `operator` is one of `exists`, `equals`, `not_equals`, or
     `contains`.
   - Comparison operators require one scalar `value`; `exists` forbids it.
3. Path traversal reads own properties only and rejects
   `__proto__`, `prototype`, and `constructor`. No expression language,
   function serialization, or `eval` is permitted.
4. A false predicate records a `PipelineSkippedResult` with
   `status: "skipped"` and reason `condition_not_met`. If its source
   step has no successful output because it failed or was skipped, the
   result reason is `condition_source_unavailable`.
5. A conditional skip is intentional control flow. It does not call the
   execution orchestrator, consume execution budget, add output to
   `ctx.outputs`, or fail a required step. A later condition referencing
   that skipped step sees its source as unavailable.
6. Each step supplies exactly one of a literal `input` or an earlier
   `inputFrom` reference. Supplying both or neither is invalid.
7. Every executed step calls the shared
   `ExecutionOrchestrator.execute()` independently with the authenticated
   authorization context. Therefore authorization, policy decisions,
   strategy/budget evaluation, credential resolution, routing, retries,
   and successful usage recording remain per-step. Input construction is
   inside the step's error boundary: an unavailable `inputFrom` source is
   recorded as a step-level `GatewayError` and follows required/optional
   failure semantics.
8. The existing platform `maxSteps` cap counts all declared steps,
   including conditional steps. `totalCostUsd` sums successful executed
   steps only. A pipeline is complete when all reached steps succeed or
   are intentionally skipped; required-step failure or cancellation
   leaves `completed: false`.

## Consequences

- Conditional branches are deterministic, inspectable and serializable
  over the public HTTP contract.
- A pipeline can branch on prior model output without embedding
  application-specific logic in RuntimeOS.
- The same tenant policy and budget controls apply to each step, and
  spend recorded by one step affects budget evaluation of subsequent
  steps in the same pipeline.
- Parallel DAG scheduling, loops, arbitrary boolean expression trees,
  external tool invocation and long-running agent lifecycle remain
  separate future requirements (including R-36); this ADR does not
  authorize them.

## Alternatives considered

- **JavaScript predicates/functions:** rejected because they cannot be
  safely represented over JSON/HTTP and would create an executable
  expression boundary.
- **General-purpose expression language:** deferred; unnecessary for the
  bounded R-35 acceptance criteria and expands parsing/security scope.
- **Parallel DAG execution:** rejected for R-35; it complicates
  deterministic budget sequencing and failure semantics and belongs to
  a separately reviewed milestone.
- **Treat a skipped step as a GatewayError:** rejected because an
  intentional false branch is not an execution failure and must not
  abort a required pipeline.
