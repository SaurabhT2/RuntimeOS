# R-36 — Bounded agent task execution runtime

**Date:** 2027-01-02  
**Repository:** `SaurabhT2/RuntimeOS`  
**Branch:** `main`  
**Status:** COMPLETE — CI VALIDATED.

## Acceptance criteria

- A validated execution plan is bound to the authenticated organization, workspace and requesting principal before dispatch.
- Every task resolves to the exact active agent manifest version. Requested capabilities must be declared by that manifest.
- The Control Plane authorizes the principal, tenant/workspace, agent/version and exact requested capability set immediately before each task. Missing policy is default-deny.
- Tasks execute through the shared RuntimeOS `ExecutionOrchestrator`; no second provider/model execution engine is introduced.
- The scheduler enforces maximum task concurrency, per-task timeout and plan deadline. Caller cancellation and timeout propagate through `ExecutionOrchestrator`, retry handling and the provider adapter `AbortSignal`.
- Only successful direct dependency outputs are made available to a task, through opaque run-scoped references. A task cannot resolve arbitrary or non-dependency output references.
- Per-task cost/token ceilings and aggregate plan cost are enforced. Task results and terminal records are immutable.
- Trace and correlation context propagate into each task envelope and the shared execution request.
- Required failure stops further dispatch; failed dependencies produce explicit skips; optional failures are retained without stopping independent tasks.
- RuntimeOS remains domain-agnostic: no business prompts, organizational knowledge or application-specific agent workflows are introduced.

## Implementation

- Added `packages/agent-runtime` with the bounded DAG executor, task lifecycle records, output isolation, cancellation and immutable run result. Each task envelope carries the policy version that authorized its exact capability set.
- Added `StaticAgentTaskAuthorizer`, a versioned default-deny policy evaluator matching exact organization, workspace, principal type/ID, agent ID/version and requested capabilities. Both hosting config loaders accept `AGENT_TASK_ACCESS_POLICIES_JSON` with required `AGENT_TASK_POLICY_VERSION`; the host can also inject a live Control Plane authorizer through `BootstrapOverrides`.
- Wired `GatewayApp.agentRuntime` in the shared `gateway-runtime` composition root. Built-in agent manifests are registered once; tasks use the same `orchestrator` instance as ordinary inference.
- Extended `ExecutionOrchestrator.execute` with an optional `AbortSignal`, passed to the provider adapter and checked by retry execution. Existing callers remain source-compatible.
- Added workspace lockfile registration and CI formatting coverage for all R-36 files.

## Security and lifecycle boundaries

- An omitted/empty agent access policy denies dispatch. Planner-supplied capability names never become grants.
- The static policy is an in-process versioned policy snapshot. Production hosts must supply the intended policy rules or a live Control Plane authorizer; no production tenant policy was changed by this release.
- Cancellation is propagated to provider adapters. A provider adapter that ignores `AbortSignal` cannot be forcibly terminated by JavaScript; this is explicitly not represented as successful cancellation.
- Run and dependency-output storage is process-local and scoped to a single run. Durable task records, cross-process lookup, checkpoints and resume remain R-38.
- Actual external tool execution is not implemented here; capability authorization and tool invocation remain distinct. Tool registry and invocation are R-37.
- Production deployment acceptance remains separate from GitHub Actions CI and is not claimed.

## Validation evidence

Focused tests cover identity binding, active manifest versions, capability authorization, concurrency, dependency isolation, required/optional failures, timeout, cancellation and aggregate plan limits. Gateway composition tests exercise authorized agent dispatch through the shared execution orchestrator and default-deny behaviour when no policy is configured.

## Exact-SHA CI evidence — 2027-01-02

- **Published main commit:** `5493d62098468311f87d4e1ec137eec85baf7427`.
- **GitHub Actions:** [run #499 / ID 53320523910](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53320523910) completed successfully on that exact SHA.
- The complete CI job passed: dependency installation, R-36 staged-file formatting, Prettier check, build, all database migrations, Vault Transit setup/integration, hardened container build and non-root checks, production Compose validation, container startup/operational smoke, dependency graph, lint, typecheck, full workspace coverage tests and coverage artifact upload.
- `agent-runtime`: 1 test file, 14/14 tests passed.
- `gateway-runtime`: 20 test files, 165/165 tests passed, including authorized agent dispatch through the shared orchestrator and default-deny configuration behaviour.
- The workflow also passed gateway-server and Vercel configuration tests, exercising versioned exact-scope agent policy loading and validation in both hosting configurations.

**R-36 status: VERIFIED — 100% implementation / 100% repository-level validation against its scoped acceptance criteria.** This does not claim durable cross-process state/checkpointing (R-38), external tool execution (R-37), or production policy/deployment acceptance.

## Final validation evidence

- Implementation commit: `5493d62098468311f87d4e1ec137eec85baf7427`.
- GitHub Actions run #499 / ID `53320523910` passed on that exact commit. All 30 workflow steps succeeded.
- The complete workflow passed formatting, build, migrations, Vault Transit setup and integration, hardened container build, non-root checks, Compose validation, container smoke test, dependency graph, lint, typecheck, coverage tests and coverage upload.
- Focused test evidence: agent-runtime 14/14; gateway-runtime bootstrap 33/33; gateway-server config 40/40; Vercel adapter config 21/21. No R-36-focused test failed.
- The full repository has existing skipped tests in unrelated suites; this closeout does not claim zero skips across the repository.
- R-36 is complete against its defined runtime acceptance criteria. Production deployment acceptance remains a separate R-34 concern; durable run persistence/checkpointing remains R-38; external tool invocation remains R-37.
