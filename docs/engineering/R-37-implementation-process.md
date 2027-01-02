# R-37 — Governed tool invocation

**Status:** VERIFIED — implementation published to main and exact-SHA CI passed.

## Decisions and boundaries

A manifest capability declaration is descriptive and never becomes an authorization grant. Tool definitions are explicitly registered and addressed by immutable version. Every invocation resolves the exact tool version, validates JSON input, asks the Control Plane for a fresh exact-scope decision, records a redacted authorization audit event, executes with a deadline and cancellation signal, validates JSON output, and records the terminal outcome.

Audit events include identity, tool/version, capability, policy version, trace/correlation IDs, outcome and duration. Arguments and results are excluded. Audit writes fail closed: if the authorization event cannot be recorded, the tool is not executed.

Idempotency keys are scoped to tenant, workspace, principal, run, task and tool version. The bounded in-memory replay guard is process-local and does not claim distributed exactly-once behaviour. Production hosts must inject an authoritative authorizer and durable audit sink. The gateway default is deny.

The existing plugin framework remains separate; R-39 owns plugin lifecycle integration and isolation. No model-side autonomous tool loop or second provider/model execution engine is introduced.

## Validation

Tests cover version lookup, default deny, per-call authorization, input/output schema validation, replay rejection, redacted audit and fail-closed audit persistence.

## Exact-SHA closeout evidence

- Main implementation/fix commit: `2e254906897c3039fc41383875e98458e49d5021`.
- GitHub Actions run #507: https://github.com/SaurabhT2/RuntimeOS/actions/runs/53328189606 — passed.
- Focused tests: tool-runtime 6/6; agent-runtime 15/15; gateway-runtime 166/166.
- Full repository CI passed: formatting, build, migrations, hardened container build, non-root/pinned-image checks, Compose profile validation, container startup smoke test, dependency graph, lint, typecheck, test-with-coverage, live Vault Transit integration and coverage upload.
- No production deployment or production configuration change was performed. Vercel preview checks were rate-limited; this does not change the GitHub Actions result or imply production deployment acceptance.
