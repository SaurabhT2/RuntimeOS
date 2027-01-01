# R-22 — Budget enforcement configuration

**Date:** 2027-01-01  
**Status:** VERIFIED — implementation, local validation, and hosted GitHub Actions all passed.

## Scope and implementation

- Both deployment applications parse BUDGET_POLICIES_JSON as a validated array of tenant budget policies.
- Both parse BUDGET_ENFORCEMENT_MODE as shadow or enforcing; omitted means the runtime default remains shadow.
- Policy validation covers tenant identifiers, positive daily/monthly and per-provider caps, threshold percentages (0–100), and supported actions.
- ENABLE_STRATEGY_LAYER is exposed by both app loaders. Enforcing mode is rejected unless the Strategy Layer is enabled.
- gateway-runtime/bootstrap rejects enforcing mode with no policies, with the Strategy Layer disabled, or without an explicitly injected DurableBudgetLedger. It never substitutes InMemoryBudgetLedger for enforcing mode.

## Safety boundary

The two deployment applications do not yet supply a verified durable budget-ledger adapter. Therefore shadow-mode observation is configurable, while production enforcing mode remains unavailable until R-24 provides and wires a durable adapter. This is intentional fail-closed behavior, not a claim that production enforcement can already be enabled.

## Validation

- Gateway Server configuration suite: 38 tests passed.
- Vercel Adapter configuration suite: 19 tests passed.
- Gateway Runtime suite: 138 tests passed, including startup rejection without policies, without a durable ledger, and with Strategy Layer disabled.
- Gateway Server full suite: 51 passed / 7 skipped; Vercel Adapter full suite: 32 passed.
- Hosted GitHub Actions passed on commit a8037e8f813a5f6a029b4f0ccba359f4f76026f0: https://github.com/SaurabhT2/RuntimeOS/actions/runs/53184202416.
- Repository validation: format check passed; build 32/32 tasks; lint 58/58; typecheck 58/58; dependency graph passed (501 modules / 975 dependencies); coverage tests 55/55 tasks passed.

## Changed areas

apps/gateway-server/src/server-config.ts, apps/vercel-adapter/src/vercel-config.ts, their configuration tests, packages/gateway-runtime/src/bootstrap.ts, packages/gateway-runtime/test/bootstrap.test.ts, and the R-22 process record, roadmap addendum, and autonomous handoff.
