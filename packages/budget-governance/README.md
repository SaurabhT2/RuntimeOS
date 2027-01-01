# @ai-gateway/budget-governance

**Status:** implemented (Engineering Milestone EM-10). Enterprise Budget &
Cost Governance (architecture §43): authoritative, cumulative spend
enforcement — distinct from `cost-optimizer`'s (architecture §33) advisory,
single-request savings recommendations. Ships in **shadow mode** by
default (Blueprint §7 EM-10's explicit risk mitigation).

## Public API

- `BudgetPolicy` / `BudgetThresholdAction` — a tenant's spend limits and
  the ordered (low-to-high) actions to take as spend approaches them
  (architecture §43.2, verbatim).
- `BudgetLedger` — tracks spend over time; `InMemoryBudgetLedger` is the
  test/development implementation and `PostgresBudgetLedger` is the
  production-durable implementation.
- `BudgetPolicyProvider` — where a `BudgetPolicy` comes from;
  `ConfigBackedBudgetPolicyProvider` (backed by `@ai-gateway/config`'s
  `ConfigSource`) and `StaticBudgetPolicyProvider` (a plain in-memory map,
  for tests/small deployments) are both provided.
- `BudgetEnforcer` / `BudgetDecision` — `DefaultBudgetEnforcer.evaluate(tenant,
plannedCostUsd, providerId)` is the one method this package's every other
  piece exists to support.
- `budgetProviderExclusionRule` — the tested `policy-engine` `RoutingRule`
  registered by the Strategy Layer budget stage; R-23 proves the resulting
  provider exclusion changes actual gateway dispatch.

## Design notes / Engineering Decisions

1. **Shadow mode is the default, not an afterthought.** Blueprint §7
   EM-10's own stated risk: "Budget Enforcer false-positive blocks —
   mitigated by shipping with a 'shadow mode' (log what would have been
   blocked, block nothing) for the first release, promoted to enforcing
   mode only after a burn-in period." `DefaultBudgetEnforcer` always
   _computes_ the real decision (so shadow-mode telemetry reflects the
   true would-be outcome), but in `"shadow"` mode (the constructor
   default) the _returned_ decision always has `allowed: true` and no
   forced constraints — a fresh deployment enforces nothing until a
   human explicitly passes `mode: "enforcing"`.
2. **A tenant with no configured `BudgetPolicy` experiences nothing.**
   `getPolicy` returning `undefined` short-circuits `evaluate` to
   `{ allowed: true, alertsTriggered: [] }` immediately — no synthesized
   default budget, no accidental enforcement for a tenant nobody
   configured (architecture §45.5's "every addition is optional and
   orthogonal to the simple path," applied here as it was to every prior
   v1.1/v1.2 addition).
3. **The daily/monthly windows are evaluated independently, and the more
   constraining one wins.** A tenant comfortably inside their monthly
   budget but about to blow their daily one still sees the daily
   threshold's action — `Math.max` of the two computed percentages, not
   an average or a monthly-only check.
4. **`downgrade_model`'s target class is a fixed, documented default
   (`"fast-extraction"`), not derived from the triggered threshold.**
   Architecture §43.2's `BudgetThresholdAction` carries no target-class
   field — there is no "downgrade to X" information in the policy itself,
   only the action name. Always downgrading to the platform's cheapest
   defined class is the conservative, always-safe interpretation; a
   per-policy configurable target class is a reasonable future extension,
   not invented here without an explicit field to hang it on.
5. **`forcedModelClassDowngrade` reuses `CostOptimizationResult.recommendedModelClassDowngrade`'s
   exact shape and travel path — no new carrier needed.** `strategy-layer`'s
   `BudgetEnforcementStage` (not this package) applies this by overriding
   the _already-existing_ field `cost-optimizer` populated earlier in the
   same pipeline run, exactly the same "a later stage can override an
   earlier one's field, `StrategyDecision`'s own shape is unchanged"
   mechanism EM-9 used for Runtime Profile adjustments. See that stage's
   own doc comment.
6. **The `providerId` parameter, before a provider is chosen.**
   Architecture §43.2's `evaluate(tenant, plannedCostUsd, providerId)`
   assumes a specific provider is already known, but §43.3 places Budget
   Enforcement _before_ Policy Engine has selected any candidate — there
   is no "the provider" yet at that point in the pipeline.
   `strategy-layer`'s `BudgetEnforcementStage` passes
   `NO_PROVIDER_SELECTED_YET` (`"*"`) in that position; this package's
   `evaluate` treats that sentinel as "skip the `perProviderSpendCapUsd`
   check, still run the tenant-wide daily/monthly checks in full." Flagged
   as a Draft ADR candidate for the Architecture Board rather than
   silently assumed to be the one correct reading of §43.2's signature.

## Fixed (EM-10 Engineering Rework): `BudgetLedger.recordSpend` production wiring

The EM-10 Independent Architecture & Engineering Review's Finding 1
identified that `recordSpend` was implemented and unit-tested in isolation
but never invoked by any production code path — `dailySpend`/`monthlySpend`
never reflected real traffic, undermining §43.1's "cumulative" tracking
claim for every real deployment. This is now fixed, entirely outside this
package: `@ai-gateway/orchestrator`'s `ExecutionOrchestratorOptions` gained
a generic, optional `onExecutionCompleted` hook (fired once per
successful, non-cache-hit `execute()` call, with the real post-execution
`providerId`/`estimatedCostUsd`), and `gateway-runtime`'s composition root
wires that hook to this package's own `BudgetLedger.recordSpend`. This
package's public interface (`BudgetLedger`, `BudgetEnforcer`,
`BudgetDecision`) did not change at all — the fix lives entirely in how
the rest of the platform calls what was already here. See
`@ai-gateway/orchestrator`'s `onExecutionCompleted` doc comment and
`docs/adr/0026-budget-spend-recording-scope.md` for the full mechanism and
its deliberate (`execute()`-only, not `executeStream()`) scope.
`gateway-runtime`'s `bootstrap.test.ts` now includes end-to-end tests
proving cross-request cumulative accrual through the real execution flow,
in both enforcing and shadow mode, and a pipeline-specific variant — not
just this package's own pre-existing, ledger-mocked unit tests.

## Fixed (EM-10 Engineering Rework): `gateway_budget_alert_total`'s `window` label

The same Review's Finding 2 identified that `emitAlertMetric` always
tagged `window: "day"`, even when a _monthly_ threshold — not the daily
one — actually drove the alert. `DefaultBudgetEnforcer.computeRealDecision`
now determines and returns which window drove `percentReached`, and
`evaluate` tags every alert with that real value. No public shape changed:
`BudgetDecision` gained no new field: `window` was already always a
private, internal concern of how this class emits its own telemetry.

## Provider-switch enforcement (R-23)

forcedProviderExclusion is carried in the immutable StrategyDecision and
forwarded to PolicyContext. The gateway composition root registers
budgetProviderExclusionRule alongside the default preferred-provider rule.
Before provider selection, the enforcer checks every configured
perProviderSpendCapUsd entry; providers already over their cap are excluded
from the candidate set when a switch_provider threshold is configured.
The routing rule never restores excluded candidates. If every candidate is
excluded, Policy Engine returns ALL_PROVIDERS_UNAVAILABLE rather than
silently selecting a prohibited provider.

The rule is exercised end-to-end by the gateway-runtime bootstrap test: after
real spend is recorded against Groq, the next distinct request selects
NVIDIA NIM. Cache-hit requests remain cache hits and do not incur new provider
spend or provider selection.

## Durable ledger and production configuration

R-24 adds `PostgresBudgetLedger`, backed by the explicit migration
`migrations/001_budget_usage_ledger.sql`. It records tenant/workspace/project,
application, user, request, correlation, provider, model, cost, token counts
and timestamp. A unique tenant/application/request key plus
`ON CONFLICT DO NOTHING` makes retry writes idempotent.

The durable ledger is injected by the Gateway Server and Vercel Adapter
composition roots when PostgreSQL is configured. It is used for both
budget spend reads and completed-execution usage accounting, independent
of Strategy Layer enablement. Production hosts must apply the migration
before startup. Enforcing mode rejects a missing durable ledger; it never
silently uses process-local spend.

R-25 exposes authenticated usage reports through `GET /v1/usage` and
`GET /v1/usage/summary`. Both routes authenticate and authorize the
requested tenant scope before reading the durable ledger. The list endpoint
supports tenant/application/provider/model/time filters and bounded
offset/limit pagination; the summary endpoint aggregates cost, token counts
and provider/model breakdowns.

## Testing strategy

- `budget-enforcer.test.ts`: every `BudgetThresholdAction` (alert,
  downgrade, switch, block) in both shadow and enforcing mode; the
  daily-vs-monthly "more constraining wins" rule; the no-policy-configured
  short-circuit; the `perProviderSpendCapUsd` path with and without
  `NO_PROVIDER_SELECTED_YET`.
- `budget-ledger.test.ts`: day/month window boundaries, per-provider
  filtering, independent tenants never sharing a ledger bucket.
- `budget-policy-provider.test.ts`: `StaticBudgetPolicyProvider` and
  `ConfigBackedBudgetPolicyProvider` (including cache invalidation via
  `ConfigSource.watch`), and schema-rejection of a malformed policy list.
- `budget-routing-rule.test.ts`: `budgetProviderExclusionRule` against a
  hand-built `ctx.budgetDecision` (the mechanism proven correct in
  isolation, independent of the fact that nothing wires it up yet).
- `telemetry.test.ts` (architecture §43.6 / ADR-015): confirms
  `gateway_budget_alert_total`/`gateway_budget_block_total` are emitted
  with a distinct metric name and label set from `gateway_failovers_total`
  and any circuit-breaker/health metric name this repository defines
  elsewhere — a real assertion against the actual metric names in use,
  not merely a claim in this README.

## Dependencies

`core-contracts`, `config` (`ConfigSource`), `telemetry`, `policy-engine`
(`RoutingRule`/`ScoredCandidate`/`PolicyContext` types, for
`budgetProviderExclusionRule` — integrated by R-23). Matches Blueprint
§4.1's table exactly.

## Architecture reference

§43 (Budget & Cost Governance); §46's ADR-013 (durable ledger
requirement), ADR-014 (referenced by `pipeline-orchestrator` for
`maxSteps`, not this package), ADR-015 (distinct metric namespace).
