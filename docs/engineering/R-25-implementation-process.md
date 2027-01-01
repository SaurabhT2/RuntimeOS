# R-25 — Usage and reporting APIs

**Date:** 2027-01-02  
**Status:** VERIFIED — local validation and hosted GitHub Actions passed.

## Acceptance

Expose authenticated and authorized usage/reporting endpoints with pagination,
filtering and tenant isolation. Reads must be backed by the durable R-24 ledger.

## Implementation

- Added `GET /v1/usage` to the shared Gateway Runtime router. It returns
  attributed usage events and `page.limit`, `page.offset`, and `page.total`.
- Added `GET /v1/usage/summary` with request count, estimated cost, input and
  output token totals, and a provider/model breakdown.
- Both routes use the existing API-key authentication path
  (`AuthMiddleware.authenticateAsync`) and invoke
  `AuthMiddleware.authorizeResource` before accessing the ledger.
- Authorization selects `usage.read_own`, `usage.read_workspace`, or
  `usage.read_organization` based on the requested scope. Application
  principals are constrained to their own application partition.
- Tenant filters include organization, workspace, project and user. Additional
  filters include application, provider, model and inclusive-start/exclusive-end
  time range. Pagination uses offset/limit, defaults to 100 records and caps
  the page size at 500.
- A missing/non-durable ledger returns HTTP 503; reporting never falls back to
  process-local state.
- The shared router means both Gateway Server and Vercel Adapter expose the
  same endpoints and authorization behaviour.

## Validation

- Added seven route tests for authenticated/authorized pagination and filters,
  user-scope isolation, unavailable durable ledger behaviour, and aggregate
  reporting.
- Gateway Runtime full test suite passed locally.
- Gateway Server and Vercel Adapter typechecks/builds passed locally.

## Security boundary

The requested tenant is authenticated and authorized before query execution.
All database values are parameterized. Tenant filters are mandatory; user
scope is enforced in SQL as well as at the authorization boundary. No
production usage data is exposed or queried by the test suite.

## Hosted CI evidence

- Commit: `210534cfbc47dc82fc593d950ead557c0ac2b855`
- GitHub Actions: https://github.com/SaurabhT2/RuntimeOS/actions/runs/53192691174
- CI applied the budget-usage migration before running the database-backed integration test.
