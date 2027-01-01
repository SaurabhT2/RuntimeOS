# R-18 — Principal-aware policy enforcement

Date: 2027-01-01

## Acceptance

A trusted principal and tenant scope must be checked at the execution boundary. Missing or invalid authorization context must be denied by default, and policy denials must carry stable, auditable reason codes.

## Implementation

- Added PolicyAuthorizationContext and PolicyAuthorizationDecision to Policy Engine.
- Production gateway bootstrap enables requireAuthorizationContext. Missing context is denied with FORBIDDEN and reason missing_authorization_context.
- Policy Engine validates principal identity/type, inference.execute authorization, credential.resolve for application principals, exact organization/workspace/project scope, and user-principal attribution where applicable.
- Authenticated context is passed from middleware into the policy engine for non-streaming, streaming and multi-step pipeline execution. Pipeline steps reuse the same trusted context and cannot silently bypass the execution policy.
- AuthorizationService now attaches stable, non-sensitive denial reasons to FORBIDDEN errors for unknown actions, resource mismatch, invalid hierarchy/scope, missing grants, owner mismatch and role/scope mismatch.
- Middleware audit telemetry records the explicit denial reason, action, resource type, principal type and redacted key identifier.
- Policy Engine emits allow/deny decision telemetry and fails closed before model candidate selection when its required authorization context is absent or inconsistent.

## Validation

- Policy Engine: 101/101 tests passed, including default-deny, missing action grant, missing credential-resolution grant, tenant mismatch and authorized principal cases.
- Middleware: 122 passed, 2 environment-gated tests skipped.
- Gateway Runtime: 133/133 tests passed.
- Pipeline Orchestrator: 15/15 tests passed.
- Full workspace build, lint, typecheck, format check, dependency graph and test-coverage gates passed.

## Remote verification (2027-01-01)

- Published main implementation commit: `03b9b080276bcf433257c771ca812c8cb2d751dc`.
- GitHub Actions CI run [#399 / ID 53149655100](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53149655100) passed on that exact commit.
- The workflow completed format check, workspace build, PostgreSQL migrations, dependency-graph check, lint, typecheck, full coverage suite, live Vault Transit R-07 verification and coverage artifact upload.

## Boundary

R-18 establishes the principal-aware inference execution boundary. Model allowlists and capability-level access grants remain separate R-19 and R-20 requirements.
