# R-35 — Governed conditional multi-step orchestration

## Acceptance criteria

- Pipelines remain sequential and enforce the existing platform-wide
  `maxSteps` cap before executing any step.
- A step may declare a JSON-safe `when` condition over an earlier
  successful step output. Supported operators: `exists`, `equals`,
  `not_equals`, and `contains`.
- Conditions use bounded own-property paths rooted at `output.text` or
  `output.json`; prototype traversal and future-step references are
  rejected.
- False conditions and unavailable sources produce explicit skipped
  outcomes, not GatewayErrors. Skipped steps do not execute, accrue spend
  or expose output to later steps.
- Every executed step re-enters the shared `ExecutionOrchestrator.execute`
  path with the authenticated authorization context. Policy and budget
  evaluation and usage recording are therefore per-step.
- Cumulative tenant spend from an earlier step can block a later step in
  the same pipeline.
- Public HTTP/OpenAPI contracts and the external pipeline-client example
  document the condition and skipped-result semantics.

## Implementation boundaries

No DAG or parallel scheduling, loops, arbitrary expression language,
dynamic code evaluation, external tool invocation or agent lifecycle is
introduced. These remain outside R-35.

## Validation evidence

Append the exact published main SHA, GitHub Actions run, test names and
counts only after the final exact-SHA workflow passes. CI validation does
not imply production deployment acceptance.

## Exact-SHA CI evidence — 2027-01-02

- **Published main commit:** `1f04413f7007ace35675001f15d793a7139d6a61`.
- **GitHub Actions:** [run #483 / ID 53312268777](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53312268777) passed on that exact SHA.
- All workflow gates passed: format, build, all database migrations, Vault Transit setup/integration, hardened container build and smoke, Compose validation, dependency graph, lint, typecheck, coverage tests and coverage upload.
- `pipeline-orchestrator`: 19 tests passed.
- Pipeline request validator: 16 tests passed.
- Pipeline HTTP route: 15 tests passed.
- `gateway-runtime`: 20 test files, 161 tests passed.
- Acceptance evidence includes all four condition operators, safe path validation, prior-step-only references, explicit skip serialization, authorization context forwarded for every executed step, and cumulative budget accounting that blocks the next step after the prior step's spend is recorded.
- The run includes other package suites with their existing documented skips; this evidence does not claim zero skipped tests across the entire repository.

**R-35 status: CI_VALIDATED on the exact published SHA above.** The feature
remains sequential and does not claim DAG/parallel agent scheduling or
production deployment acceptance.
