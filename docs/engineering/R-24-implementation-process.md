# R-24 — Persistent usage accounting

**Date:** 2027-01-02  
**Status:** VERIFIED — local validation and hosted GitHub Actions passed.

## Acceptance

A durable usage/cost ledger records actual completed execution usage, attributed
to tenant, application, model, provider and request. Writes are idempotent,
survive process restarts, and provide the authoritative spend source used by
budget enforcement.

## Implementation

- Added `PostgresBudgetLedger` in `packages/budget-governance`.
- Added explicit migration `001_budget_usage_ledger.sql` with tenant,
  workspace, project, application, user, request, correlation, provider,
  model, cost, token and timestamp fields.
- A unique tenant/workspace/project/application/request key and
  `ON CONFLICT DO NOTHING` make retry delivery idempotent.
- Daily/monthly and provider-specific spend reads aggregate from PostgreSQL.
  Usage list and summary queries are parameterized and tenant scoped.
- The orchestrator completion hook now records the actual post-execution
  provider, selected model, estimated cost, token counts, request ID and
  application partition. Usage recording is independent of Strategy Layer
  enablement; the existing hook remains best-effort so a reporting write
  failure does not turn a successful inference into a failed response.
- Gateway Server and Vercel Adapter inject the durable ledger from their
  PostgreSQL composition roots. Startup checks the migrated table and
  enforcing mode continues to reject a missing durable ledger.
- Added `migrate:budget-ledger` and made CI apply the migration before tests.
  Normal application startup does not mutate database schema.

## Validation

- Budget Governance focused suite: 51 tests passed, including 4 new
  PostgreSQL ledger contract tests.
- Gateway Runtime durable-usage bootstrap, route and lifecycle tests passed; the usage route suite now covers seven authorization, filtering, pagination and failure cases.
- Added a PostgreSQL-backed integration test proving persistence across
  separate ledger instances, idempotent retry handling, spend aggregation
  and usage reporting. It runs in CI when `DATABASE_URL` is available.
- Budget Governance, Gateway Runtime, Gateway Server and Vercel Adapter
  builds/typechecks passed locally.

## Operational boundary

No production database was migrated and no production environment values
were changed by this implementation. The migration is explicit and is
applied by the CI database workflow. A deployment must apply it before
starting a host that uses the durable ledger. The application fails startup
rather than silently using volatile accounting when enforcing mode requires
durability.

## Hosted CI evidence

- Commit: `210534cfbc47dc82fc593d950ead557c0ac2b855`
- GitHub Actions: https://github.com/SaurabhT2/RuntimeOS/actions/runs/53192691174
- CI applied the budget-usage migration before running the database-backed integration test.
