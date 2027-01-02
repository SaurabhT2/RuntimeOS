# ADR-0042: Governed tool invocation

**Status:** Accepted — 2027-01-02

## Context

R-36 established bounded agent execution and explicitly separated declared capabilities from actual external tool invocation. A manifest declaration is descriptive and must never be treated as an authorization grant. The existing plugin-system package owns plugin lifecycle/discovery, not invocation authorization.

## Decision

Introduce @ai-gateway/tool-runtime with an immutable version-addressed registry and bounded invocation pipeline. Each call validates JSON input, resolves the exact tool version, asks the Control Plane for a fresh exact-scope decision, records a redacted authorization audit event, executes with deadline/cancellation, validates output and records terminal outcome. The gateway composition root defaults to deny when no authorizer is injected.

Invocation idempotency keys are scoped to tenant, workspace, principal, run, task and tool version. The in-memory replay guard is bounded and process-local; it does not claim distributed exactly-once behaviour. Audit persistence is injected and fail-closed.

Agent task executors receive an invocation closure bound to the current authenticated task context. Tools are never available solely because an agent manifest declares a capability. The plugin system remains separate; R-39 addresses plugin integration.

## Consequences

RuntimeOS exposes controlled external tool invocation without coupling business workflows to tools or creating a second model execution engine. Production hosts must inject registered definitions, an authoritative invocation authorizer and a durable audit sink.
