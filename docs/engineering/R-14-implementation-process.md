# R-14 — Automatic model selection

Date: 2027-01-01

## Acceptance

Automatic routing must choose only eligible providers/models after task and capability filtering, hard request constraints, provider health, cost and latency evaluation. The final ranked candidates and fallback chain must not reintroduce a candidate that violates a hard constraint.

## Implementation

- Task classification now carries maxLatencyMs as a hard capability requirement.
- Candidate Query filters any model whose observed p99 latency exceeds the caller's maximum latency.
- Automatic routing reads one health snapshot per provider for each decision. Unhealthy providers are removed when healthy eligible providers exist.
- If every eligible provider is unhealthy, selection fails closed with ALL_PROVIDERS_UNAVAILABLE and reason no_healthy_candidates.
- Ranking and fallback assembly consume the same health observations used for eligibility, avoiding inconsistent health reads during one decision.
- Existing max-cost, minimum-context, JSON, streaming, task affinity and explicit-selection constraints remain in the same query/scoring path.

## Validation

- Policy Engine: 101/101 tests passed.
- New tests prove unhealthy providers are excluded, all-unhealthy candidate sets fail closed, and maxLatencyMs is a hard p99 filter.
- Full workspace build, lint, typecheck, format check, dependency graph and test-coverage gates passed.

## Remote verification (2027-01-01)

- Published main implementation commit: `03b9b080276bcf433257c771ca812c8cb2d751dc`.
- GitHub Actions CI run [#399 / ID 53149655100](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53149655100) passed on that exact commit.
- The workflow completed format check, workspace build, PostgreSQL migrations, dependency-graph check, lint, typecheck, full coverage suite, live Vault Transit R-07 verification and coverage artifact upload.

## Boundary

Health snapshots are supplied by the shared health monitor. R-16 adds credential-injected provider health discovery so the host can refresh these snapshots. No live provider reachability is inferred from fixture-based CI.
