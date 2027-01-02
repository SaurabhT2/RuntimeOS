# R-35 — Governed conditional multi-step orchestration

## Acceptance criteria

- Pipelines remain sequential and enforce the existing platform-wide
  `maxSteps` cap before executing any step.
- Each step supplies exactly one of a literal `input` or an earlier
  `inputFrom` reference; supplying both or neither is rejected.
- Step IDs are unique and reserved prototype-related names are rejected.
- A step may declare a JSON-safe `when` condition over an earlier
  successful step output. Supported operators: `exists`, `equals`,
  `not_equals`, and `contains`.
- Conditions use bounded own-property paths rooted at `output.text` or
  `output.json`; prototype traversal and future-step references are
  rejected.
- False conditions and unavailable condition sources produce explicit
  skipped outcomes, not GatewayErrors. Skipped steps do not execute,
  accrue spend or expose output to later steps.
- If an `inputFrom` source has no successful output, input construction is
  recorded as a step-level GatewayError and follows required/optional
  failure semantics; it does not escape the pipeline error boundary.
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

- **Published main commit:** `bb6c310ce1a12c620aa52f20a15dee827db1928d`.
- **GitHub Actions:** [run #488 / ID 53316239880](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53316239880) passed on that exact SHA.
- All workflow gates passed: staged-file formatter, format check, build, database migrations, Vault Transit setup/integration, hardened container build and non-root checks, production Compose validation, container operational smoke, dependency graph, lint, typecheck, full coverage tests and coverage upload.
- `pipeline-orchestrator`: 22 tests passed.
- Pipeline request validator: 17 tests passed.
- Pipeline HTTP route: 16 tests passed.
- `gateway-runtime`: 20 test files, 163 tests passed.
- Acceptance evidence includes all four condition operators; bounded own-property paths; prototype traversal and reserved step-ID rejection; prior-step-only references; exclusive `input`/`inputFrom` validation; explicit skip serialization; required/optional input-preparation failure semantics; authenticated authorization context forwarded for every executed step; and cumulative budget accounting that blocks a later step after earlier spend is recorded.
- Other repository packages retain their existing documented skipped tests; this evidence does not claim zero skipped tests across the entire repository.

**R-35 status: CI_VALIDATED on the exact published SHA above.** R-35 is
sequential conditional orchestration, not DAG/parallel agent scheduling.
Production deployment acceptance remains separate.
