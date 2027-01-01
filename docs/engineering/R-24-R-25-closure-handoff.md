# RuntimeOS autonomous handoff — R-24 and R-25

**Updated:** 2027-01-02
**Status:** VERIFIED — R-24 and R-25 are closed.

This handoff supersedes earlier notes that described the usage ledger or public usage routes as outstanding.

## R-24 — Persistent usage accounting

- PostgreSQL-backed append-only ledger records tenant, workspace, project, user, application, request, correlation, provider, model, cost, token counts and timestamp.
- Unique tenant/application/request key plus `ON CONFLICT DO NOTHING` makes retries idempotent.
- Budget spend reads and usage reports share the durable ledger.
- Gateway Server and Vercel Adapter inject it from their PostgreSQL composition roots. Startup verifies the migration; enforcing mode remains fail-closed without a durable ledger.
- Successful execution accounting is independent of Strategy Layer enablement.

## R-25 — Usage/reporting APIs

- `GET /v1/usage` returns tenant-scoped events and bounded offset/limit pagination.
- `GET /v1/usage/summary` returns request count, cost, token totals and provider/model breakdown.
- Both endpoints authenticate API keys and authorize own/workspace/organization scope before querying.
- Filters cover organization, workspace, project, user, application, provider, model and time range. Page size is capped at 500.
- Missing durable reporting storage returns HTTP 503; there is no in-memory fallback.

## Validation and publication gate

Local checks passed: format, workspace build, lint, typecheck and workspace coverage. Focused tests cover idempotent writes, tenant filtering, spend aggregation, usage pagination, application/user authorization, missing storage, and execution accounting when Strategy Layer is disabled.

The CI workflow applied `001_budget_usage_ledger.sql` before tests. The PostgreSQL integration test verified persistence across separate ledger instances, retry idempotency, spend aggregation and usage reporting. Hosted CI passed on commit `210534cfbc47dc82fc593d950ead557c0ac2b855`: https://github.com/SaurabhT2/RuntimeOS/actions/runs/53192691174.
