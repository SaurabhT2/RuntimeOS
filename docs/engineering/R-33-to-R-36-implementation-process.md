# RuntimeOS R-33 through R-36 — implementation and execution handoff

**Date:** 2027-01-02  
**Repository:** `SaurabhT2/RuntimeOS`  
**Branch:** `main`  
**Execution procedure:** `docs/engineering/GITHUB-ACTIONS-EXECUTION-WORKFLOW.md`  
**Vercel constraint:** no Vercel sandbox/workspace execution until 2027-02-01.

## 1. Purpose

This document records the implementation path and the evidence boundary for R-33 through R-36. The work must continue through source inspection, implementation, GitHub object publication, Actions execution, log-based recovery and release-specific acceptance. The GitHub publication API is not itself a test runner.

## 2. R-33 — Operational API and OpenAPI

### Existing and delivered source

- `packages/gateway-runtime/src/dispatch.ts` registers `GET /live` and `GET /ready` in the shared gateway router.
- `packages/gateway-runtime/src/http/routes/operational.ts` implements process liveness and application readiness.
- `docs/api/openapi.yaml` documents the operational and existing gateway endpoints, including API-key security for protected routes.

### Semantics

- `/live` returns `200 { "status": "alive" }` and does not contact providers or dependencies.
- `/ready` returns ready only after the shared `GatewayApp` composition is initialized; it is deliberately distinct from provider health.
- `/v1/health` remains the provider-health endpoint and may return degraded/unhealthy status independently of process readiness.
- Execution and usage routes remain protected by the existing gateway authentication/policy path. Do not make operational endpoints an authentication bypass for protected operations.

### Remaining acceptance

The operational routes need route-level tests for unauthenticated liveness/readiness, readiness independence from provider health, 404/405 behaviour and the documented OpenAPI contract. Verify the test file and exact CI run before marking R-33 validated. External ingress/load-balancer health probes should target the appropriate endpoint.

## 3. R-34 — Deployment acceptance

The source repository currently contains deployment documentation, including `docs/release/DEPLOYMENT.md` and `docs/release/DEPLOYMENT-VERCEL.md`, but the presence of documentation is not proof of a reproducible container or production deployment.

Acceptance must cover:

- reproducible build artifact/container and pinned runtime;
- non-root execution, minimal runtime image and deterministic start command;
- TLS termination at a documented trusted ingress boundary (or direct TLS where the platform owns it);
- secrets supplied by a secret manager/environment injection, never committed into image layers;
- readiness/liveness probes mapped to `/ready` and `/live`;
- safe rollout and rollback to a previously verified image/commit;
- post-deployment authenticated smoke tests for execution and usage, plus unauthenticated operational probes.

Vercel deployment acceptance is explicitly pending until Vercel access is available on/after 2027-02-01. GitHub Actions CI can still validate container builds and test scripts; it cannot prove that a production Vercel deployment is healthy.

## 4. R-35 — Multi-step orchestration

The current `@ai-gateway/pipeline-orchestrator` is wired into `GatewayApp` and the `POST /v1/execute/pipeline` route. It sequences steps through the same `ExecutionOrchestrator.execute()` used for ordinary requests, so policy, provider, retry and usage behaviour are not reimplemented.

Current implemented behaviour includes:

- sequential step execution;
- context derived from successful earlier step outputs;
- required-step failure stops later steps;
- optional-step failure is recorded and later steps continue;
- cancellation is checked between steps;
- platform-configured maximum step count is enforced before execution;
- pipeline results include per-step outcomes, aggregate successful-step cost, latency and completion state.

The roadmap R-35 criterion additionally calls for **conditional steps** and explicit per-step policy/budget enforcement evidence. Do not treat the current sequential pipeline as satisfying conditional execution unless the condition contract, runtime evaluation and tests are implemented. Each step must continue to use the ordinary governed execution path; no bypass of authorization, budget enforcement or execution telemetry is acceptable.

## 5. R-36 — Agent execution primitives

The repository already contains:

- `@ai-gateway/agent-registry`: versioned agent manifest contract and in-memory registry;
- `@ai-gateway/agent-orchestration`: plan/task contracts, tenant/workspace identity, capability requests, authorized capability envelope, budget limits, trace context, validation and deterministic DAG scheduling helpers.

The package README explicitly says these are primitives/contracts: they do not dispatch agents, grant tools, persist runs or execute tasks. The plan and scheduler are not a live agent runtime.

R-36 is not complete until the platform provides and tests:

- a bounded executor/dispatcher interface with an implementation that routes tasks through authorized RuntimeOS execution;
- lifecycle state transitions and immutable terminal results;
- timeout and cancellation enforcement;
- tenant/workspace/principal binding and revalidation of agent version/capability grants before dispatch;
- concurrency and aggregate budget enforcement across a plan, not merely plan-shape validation;
- trace/correlation propagation into each task execution and result;
- dependency output isolation and explicit failure/skip semantics.

No planner-supplied capability list may be treated as an authorization grant. The Control Plane must authorize the principal, agent, requested capability and action before dispatch. No business-domain agent prompts or knowledge should be added to RuntimeOS.

## 6. Evidence ledger

### Initial publication and CI

- Baseline main SHA: `32ee98dd2e4984d9b3e09ae29b2e761e41603cad`.
- Commit: `72fab12e581b7f0d5d898d38128987caa3a86361`.
- GitHub Actions run #461 / ID `53292110293`.
- Result: success on the exact commit. The runner passed format, build, migrations, dependency graph, lint, typecheck, full coverage tests and live Vault Transit integration.
- This proves the published source compiled and the repository CI suite passed. It does not by itself prove the full R-33 acceptance, R-34 deployment acceptance, conditional R-35 behaviour or live R-36 agent dispatch.

### Follow-up changes

Record each follow-up commit and its exact Actions run below. Never reuse the run number from a prior commit as evidence for a later commit.

| Release | Implementation commit                        | CI run      | Release-specific evidence                                                        | Status      |
| ------- | -------------------------------------------- | ----------- | -------------------------------------------------------------------------------- | ----------- |
| R-33    | 72fab12e581b7f0d5d898d38128987caa3a86361     | #461 passed | Operational route tests and OpenAPI conformance still require exact verification | In progress |
| R-34    | —                                            | —           | Container/deployment and rollback smoke evidence not yet recorded                | In progress |
| R-35    | Existing pipeline implementation             | —           | Conditional-step acceptance not yet demonstrated                                 | In progress |
| R-36    | Existing registry/plan/scheduler foundations | —           | Live bounded task executor and lifecycle not yet demonstrated                    | In progress |

## 7. Next agent instructions

1. Read `GITHUB-ACTIONS-EXECUTION-WORKFLOW.md` first.
2. Re-fetch main and inspect exact current source; this handoff is not a substitute for live repository state.
3. Complete R-33 route/OpenAPI tests and verify the exact SHA in Actions.
4. Implement and test R-35 conditional-step semantics without bypassing the existing execution path.
5. Design and implement R-36 task dispatch/lifecycle only behind explicit Control Plane authorization and aggregate resource limits.
6. Add R-34 reproducible deployment artefacts and CI smoke tests; keep Vercel-specific production validation pending until 2027-02-01.
7. Update the roadmap and this ledger only when the evidence exists.
