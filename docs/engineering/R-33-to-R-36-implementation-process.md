# RuntimeOS R-33 through R-36 — implementation and execution handoff

**Date:** 2027-01-02  
**Repository:** `SaurabhT2/RuntimeOS`  
**Branch:** `main`  
**Execution procedure:** `docs/engineering/GITHUB-ACTIONS-EXECUTION-WORKFLOW.md`  
**Vercel constraint:** no Vercel sandbox/workspace execution until 2027-02-01.

## 1. Purpose

This document records the implementation path and the evidence boundary for R-33 through R-36. The work must continue through source inspection, implementation, GitHub object publication, Actions execution, log-based recovery and release-specific acceptance. The GitHub publication API is not itself a test runner.

## 2. R-33 — Operational API and OpenAPI

### Delivered source

- `packages/gateway-runtime/src/dispatch.ts` registers `GET /live` and `GET /ready` in the shared gateway router.
- `packages/gateway-runtime/src/http/routes/operational.ts` implements process liveness and application readiness.
- `docs/api/openapi.yaml` documents the operational and existing gateway endpoints, including API-key security for protected routes.
- `packages/gateway-runtime/test/http/routes/operational.test.ts` exercises the live HTTP routes and checks the OpenAPI contract.

### Runtime semantics

- `/live` returns `200 { "status": "alive" }` and does not contact providers or dependencies.
- `/ready` returns ready only after the shared `GatewayApp` composition is initialized; it is deliberately distinct from provider health.
- `/v1/health` remains the provider-health endpoint and may return degraded/unhealthy status independently of process readiness.
- Execution and usage routes remain protected by the existing gateway authentication/policy path. Operational endpoints are not an authentication bypass for protected operations.
- Unknown paths return 404; unsupported methods on known paths return 405.

### Acceptance covered by tests

- Unauthenticated liveness and readiness responses, including JSON content type and exact response payloads.
- Readiness remains 200 when every provider adapter is unhealthy, while provider health returns 503.
- 404 for unknown routes and 405 for POST requests to GET-only operational routes.
- OpenAPI 3.1 declares both operational GET operations, exact 200 response status constants, the readiness 503 `not_ready` payload, and no API-key security on operational probes.
- OpenAPI explicitly retains API-key security for execute, streaming, pipeline and usage operations.

The implementation is considered source-complete. CI validation is recorded in the evidence ledger only after the exact published commit has a successful GitHub Actions run.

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

R-35's conditional-step and per-step governance criteria are implemented and
 CI-validated. The public contract uses bounded declarative predicates, each
 executed step re-enters the ordinary governed execution path, and cumulative
 tenant spend can block a later step. The final exact-SHA evidence is recorded
 in `R-35-implementation-process.md`; do not expand this milestone into DAG,
 parallel scheduling or agent lifecycle work.

## 5. R-36 — Agent execution primitives

R-36 is implemented and CI-validated. The new `@ai-gateway/agent-runtime` package is the live bounded executor composed into `GatewayApp.agentRuntime`, not merely a plan/scheduler contract.

The runtime now provides:

- bounded DAG dispatch with maximum concurrency, per-task timeout and plan deadline;
- tenant/workspace/principal binding and exact active agent-manifest version checks;
- default-deny, versioned Control Plane authorization for exact organization, workspace, principal type/ID, agent ID/version and requested capabilities;
- per-task authorization immediately before dispatch, with the policy version recorded in the execution envelope;
- execution through the shared RuntimeOS `ExecutionOrchestrator`, with task budget constraints and `AbortSignal` propagated through retry and provider adapter layers;
- caller cancellation, timeout, required/optional failure semantics and explicit skipped states;
- run-scoped opaque dependency output references; only successful direct dependency outputs can be resolved by a task;
- immutable terminal records, aggregate plan cost accounting, token totals and trace/correlation propagation.

Gateway Server and Vercel configuration accept `AGENT_TASK_ACCESS_POLICIES_JSON` and the required `AGENT_TASK_POLICY_VERSION`. An omitted policy remains default-deny. A host can inject a live Control Plane authorizer through the shared bootstrap override.

The runtime is domain-agnostic. It does not execute external tools; that is R-37. Run/output storage is process-local; durable persistence, restart recovery and checkpoint/resume are R-38. Production deployment acceptance remains separate under R-34.

## 6. Evidence ledger

### Baseline and preceding CI

- Baseline main SHA: `32ee98dd2e4984d9b3e09ae29b2e761e41603cad`.
- Commit: `72fab12e581b7f0d5d898d38128987caa3a86361`.
- GitHub Actions run #461 / ID `53292110293` passed on that exact commit. It covered format, build, migrations, dependency graph, lint, typecheck, full coverage tests and live Vault Transit integration.
- Follow-up formatting correction: `89ef0fc62b4ec1748a0ab6322be7e3bdf3aca82e`; GitHub Actions run #463 / ID `53301708124` passed on that exact commit.
- Neither preceding run alone established the R-33 OpenAPI contract assertions added in this follow-up.
- Run #464 / ID `53302810542` failed because Prettier flagged `operational.test.ts`.
- Run #465 / ID `53304004478` reproduced the same test-file formatting failure after the first attempted correction.
- Run #466 / ID `53304346077` checked commit `a1e8bc07eca3157c4ce7c6079e89f1527594438a` and failed the format gate on `operational.test.ts` only. PostgreSQL and Redis initialized healthy; build, migrations, dependency graph, lint, typecheck and tests were skipped.
- Run #467 / ID `53304589196` checked commit `8d72d529b4ac6f9a946efd2fe236f1a3a41064de` and again failed the format gate on `operational.test.ts` only. The actual remaining mismatch was two single-quoted assertion strings, contrary to the repository Prettier setting `singleQuote: false`. The evidence-ledger document was not flagged; the earlier statement that it was also unformatted was incorrect.
- Run #468 / ID `53304843838` checked commit `59a293a4dda9a5d0553101e328bce73018ebfbf6`. Format, build, all database migrations, Vault Transit setup and dependency graph checks passed. Lint then failed at `operational.test.ts:96:39` with ESLint `no-regex-spaces`: the route-section regex contained two literal spaces. Typecheck and tests were skipped because lint failed.
- The next correction replaced the two literal spaces in that regex with the explicit quantifier ` {2}`. This preserves the test's route-section matching semantics and addresses the exact ESLint diagnostic; no assertion is disabled or weakened.
- Run #469 / ID `53305473274` passed on exact commit `d0f49ac41e1766d8def33c7297d810ccf3661ab3`. Format, build, all migrations, Vault Transit setup, dependency graph, lint, typecheck, full coverage tests, live Vault Transit integration and coverage upload all passed. The `gateway-runtime` suite reported 20 test files and 154 passing tests; `test/http/routes/operational.test.ts` specifically reported 6 passing tests. Coverage for `src/http/routes/operational.ts` was 100% statements and 100% lines. R-33 is CI-validated on this commit; production deployment acceptance remains a separate R-34 concern.

### Follow-up release evidence

- **R-33:** Route and OpenAPI contract tests are present and passed on exact commit `d0f49ac41e1766d8def33c7297d810ccf3661ab3` in run #469 / ID `53305473274`. All required CI steps passed; the gateway-runtime suite reported 154 passing tests, including all 6 operational/OpenAPI tests. R-33 is CI-validated; production deployment acceptance remains separate.
- **R-34:** Container/deployment and rollback smoke evidence is not yet recorded. Status: in progress.
- **R-35:** Conditional-step acceptance is CI-validated on
  `bb6c310ce1a12c620aa52f20a15dee827db1928d`, run #488 / ID
  `53316239880`; 22 pipeline-orchestrator, 17 validator, 16 route and
  163 gateway-runtime tests passed. Status: complete (CI-validated).
- **R-36:** Complete and CI-validated on exact implementation commit `5493d62098468311f87d4e1ec137eec85baf7427`, GitHub Actions run #499 / ID `53320523910`. All 30 workflow steps passed; focused agent-runtime tests 14/14, gateway bootstrap 33/33, gateway-server config 40/40 and Vercel config 21/21 passed. See `R-36-implementation-process.md`.

## 7. Next agent instructions

1. Read `GITHUB-ACTIONS-EXECUTION-WORKFLOW.md` first.
2. Re-fetch main and inspect exact current source; this handoff is not a substitute for live repository state.
3. Preserve the R-33 and R-35 CI-validated baselines; do not reopen them without new evidence.
4. R-36 is complete and CI-validated. Proceed to R-37 governed external tool registry and invocation, preserving the R-36 authorization boundary.
5. Keep R-38 durable run persistence, checkpointing and restart recovery separate from the process-local R-36 runtime.
6. Add R-34 reproducible deployment artefacts and CI smoke tests; keep Vercel-specific production validation pending until 2027-02-01.
7. Update the roadmap and this ledger only when the evidence exists.
