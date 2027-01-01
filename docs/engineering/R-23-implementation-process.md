# R-23 — Budget action routing

**Date:** 2027-01-01  
**Status:** VERIFIED — implementation, local validation, and hosted GitHub Actions all passed.

## Architecture decision

ADR-0025 is accepted. The optional budgetDecision is carried by the immutable StrategyDecision and forwarded by the orchestrator into PolicyContext. The Policy Engine remains structurally typed and does not import budget-governance.

## Implementation

- DefaultBudgetEnforcer evaluates every configured per-provider cap before provider selection (NO_PROVIDER_SELECTED_YET). It returns all over-cap providers when switch_provider is configured; a cap breach without that action blocks, and a tenant-wide block takes precedence.
- BudgetEnforcementStage carries the complete BudgetDecision in StrategyContext, preserving the forced model downgrade behavior.
- assembleDecision includes the optional decision in the deeply frozen StrategyDecision.
- orchestrator forwards the decision to PolicyContext for both execute and executeStream.
- The gateway-runtime composition root registers budgetProviderExclusionRule alongside preferredProvidersRule.
- The routing rule removes excluded providers without restoring them when the filtered candidate set is empty. Policy Engine then returns ALL_PROVIDERS_UNAVAILABLE; no excluded provider is silently reintroduced.

## End-to-end evidence

The gateway-runtime bootstrap integration test records actual spend from a Groq execution, verifies the following strategy decision excludes Groq, confirms direct Policy Engine selection chooses NVIDIA NIM, and executes a distinct follow-up request that is dispatched to NVIDIA NIM. It also verifies that excluding all available candidates fails closed.

## Validation

- Budget Governance: 44 tests passed.
- Strategy Layer: 57 tests passed.
- Gateway Runtime: 138 tests passed, including the real provider-switch dispatch and all-candidates-excluded tests.
- Budget Governance: 44 passed; Strategy Layer: 57 passed; Gateway Server: 51 passed / 7 skipped; Vercel Adapter: 32 passed.
- Hosted GitHub Actions passed on commit a8037e8f813a5f6a029b4f0ccba359f4f76026f0: https://github.com/SaurabhT2/RuntimeOS/actions/runs/53184202416.
- Repository validation: format check passed; build 32/32 tasks; lint 58/58; typecheck 58/58; dependency graph passed (501 modules / 975 dependencies); coverage tests 55/55 tasks passed.

## Changed areas

Budget Governance enforcer/routing rule/types/tests; Strategy Layer types, stage, pipeline and tests; Policy Engine PolicyContext; orchestrator; gateway-runtime composition root and integration tests; ADR-0025, README and known-limitations documentation.
