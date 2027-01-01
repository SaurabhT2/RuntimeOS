import type { PolicyContext, RoutingRule, ScoredCandidate } from "@ai-gateway/policy-engine";

/**
 * Applies budget-driven provider exclusions as a hard candidate filter.
 * PolicyContext exposes the minimal structural shape needed by this rule;
 * budget-governance remains the owner of the full BudgetDecision contract.
 */
export const budgetProviderExclusionRule: RoutingRule = {
  name: "budget-provider-exclusion",
  applies(ctx: PolicyContext): boolean {
    return Boolean(ctx.budgetDecision?.forcedProviderExclusion?.length);
  },
  apply(candidates: ScoredCandidate[], ctx: PolicyContext): ScoredCandidate[] {
    const excluded = new Set(ctx.budgetDecision?.forcedProviderExclusion ?? []);
    if (excluded.size === 0) {
      return candidates;
    }
    const filtered = candidates.filter((c) => !excluded.has(c.providerId));
    return filtered;
  },
};
