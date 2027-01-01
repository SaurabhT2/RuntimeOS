# ADR-0025: `BudgetEnforcer.evaluate`'s `providerId` parameter, and `forcedProviderExclusion`'s missing carrier to Policy Engine

**Status:** Accepted — implemented in R-23 (2027-01-01)
**Date:** 2027-01-01 (original proposal 2026-07-17; decision recorded 2027-01-01)
**Format:** Context / Decision / Consequences / Alternatives

> **Note on this draft:** Neither issue below is a defect in EM-10's own
> deliverable — both are genuine, verified gaps between what architecture
> §43.2's interface signature and §43.3's pipeline placement literally
> require and what a frozen interface (`StrategyDecision`, §30.3) can
> actually carry at that point in the pipeline. Filed per this milestone's
> "document any discrepancy, do not silently resolve conflicts" instruction
> — the same discipline ADR-0019/0020 already established for equivalent
> EM-8/EM-9 findings.

## Context

**(a) `BudgetEnforcer.evaluate(tenant, plannedCostUsd, providerId)`'s
`providerId` parameter assumes a specific provider is already known.**
Architecture §43.3 places Budget Enforcement "as the last step of the
Optimization Pipeline ... immediately before the `StrategyDecision` is
handed to the Policy Engine" — i.e., _before_ Policy Engine's Candidate
Query/Scoring/Ranking (§13.2) has selected, or even enumerated, any
candidate. At that point in the pipeline, there is no "the provider" for
`perProviderSpendCapUsd` to check against. `@ai-gateway/budget-governance`'s
`NO_PROVIDER_SELECTED_YET` sentinel (`"*"`) is this milestone's resolution:
`BudgetEnforcementStage` passes it, and `DefaultBudgetEnforcer.evaluate`
originally treated it as "skip the per-provider cap check, still run the
tenant-wide daily/monthly checks in full." R-23 closes this gap: the sentinel
now means evaluate every configured provider cap before provider selection,
as recorded in the accepted decision below.

**(b) `BudgetDecision.forcedProviderExclusion` has no carrier from
`strategy-layer` (where it's computed) to `policy-engine` (where it would
need to be applied).** `forcedModelClassDowngrade` doesn't have this
problem: it's folded into the _already-existing_
`optimizations.cost.recommendedModelClassDowngrade` field
(`BudgetEnforcementStage`), which was already part of `StrategyDecision`
(§30.3) and already flows to `policy-engine` (EM-9's activation).
`forcedProviderExclusion` has no analogous existing field — `StrategyDecision`
is frozen, and `AIStrategyLayer.buildStrategy`'s return type (the _only_
channel from `strategy-layer` to `orchestrator`) cannot be widened without
violating that freeze. `@ai-gateway/budget-governance`'s
`budgetProviderExclusionRule` is a real, independently-tested
`policy-engine` `RoutingRule` that reads a `ctx.budgetDecision` field
nothing currently populates — correct and ready, not yet reachable.

Both gaps are downstream of the same root cause: architecture §43's design
was specified assuming data can move freely between the Optimization
Pipeline and the Policy Engine, but §30.3's frozen `StrategyDecision` is
the only channel between them, and it wasn't designed with Budget
Governance's specific needs in mind (unsurprising — §30.3 predates §43 by
several milestones).

## Decision

**Accepted resolution: use the existing Strategy Layer → StrategyDecision →
orchestrator → PolicyContext data path.** Add an optional immutable
budgetDecision field to StrategyDecision; this is an additive extension
approved by this ADR to the architecture §30.3 contract. BudgetEnforcementStage
places the complete decision on StrategyContext, assembleDecision includes it
in the deeply frozen result, and orchestrator forwards it to PolicyContext.
budget-governance remains the owner of the decision and routing rule; Policy
Engine consumes the structural context field and does not gain a dependency
on budget-governance.

Before provider selection, NO_PROVIDER_SELECTED_YET means evaluate every
configured perProviderSpendCapUsd entry against that provider's recorded
daily spend plus planned cost. With switch_provider, every breached provider
is returned in forcedProviderExclusion; without that action, a breach blocks.
A tenant-wide block action takes precedence. The gateway composition root
registers budgetProviderExclusionRule alongside preferredProvidersRule. The
rule hard-filters candidates and never restores excluded providers. If no
candidates remain, Policy Engine returns ALL_PROVIDERS_UNAVAILABLE.

This preserves pre-selection Budget Enforcement placement and package
dependency direction. It avoids the more invasive per-candidate enforcer call
and avoids a module-level side channel. Shadow mode continues to strip all
enforcement effects from the returned decision.

## Consequences

- Provider-specific caps and switch_provider actions now affect live routing.
  A verified gateway-runtime integration test records real spend against
  Groq and confirms the next distinct request is routed to NVIDIA NIM.
- The optional StrategyDecision.budgetDecision field is immutable with the
  rest of the decision and absent when Budget Governance is not configured.
- Exclusions are hard constraints. If all candidates are excluded, the
  request fails closed with ALL_PROVIDERS_UNAVAILABLE.
- NO_PROVIDER_SELECTED_YET evaluates all configured provider caps before
  selection without moving budget-policy ownership into Policy Engine.
- Enforcing mode still requires an explicitly injected durable ledger.
  Neither deployment app currently supplies one; until R-24 delivers a
  verified durable adapter, production deployments remain in shadow mode
  and enforcing-mode startup fails closed.

## Alternatives considered

- **Invent a carrier now (e.g., a module-level side channel between
  `strategy-layer` and `orchestrator`) rather than wait for a Board
  decision.** Rejected: this would be exactly the kind of architecture
  workaround this project's governance exists to prevent — a side channel
  bypassing the documented `AIStrategyLayer.buildStrategy` →
  `StrategyDecision` → `orchestrator` data flow is a bigger, less visible
  deviation than the documented gap it would "fix."
- **Treat `NO_PROVIDER_SELECTED_YET` as definitely wrong and block on a
  Board ruling before shipping any Budget Governance at all.** Rejected:
  Blueprint §7 EM-10's own shadow-mode-first rollout plan is specifically
  designed to let real behavior (including this interpretation) be
  observed and corrected before enforcement is ever turned on — shipping
  a documented, reasonable interpretation in shadow mode is lower-risk
  than blocking the whole milestone on a Board session.
