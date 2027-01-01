import { GatewayError, type ExecuteRequest } from "@ai-gateway/core-contracts";
import type { ModelRegistry } from "@ai-gateway/model-registry";
import { DEFAULT_RETRY_POLICY, type HealthMonitor } from "@ai-gateway/reliability";
import { queryCandidates } from "./candidate-query.js";
import { scoreCandidates } from "./model-scorer.js";
import { applyPrioritization, preferredProvidersRule, rankCandidates } from "./routing-rules.js";
import {
  deriveCapabilityRequirement,
  deriveExecutionPlanOverrides,
  deriveStrategySignals,
} from "./strategy-signals.js";
import { classifyTask } from "./task-classifier.js";
import type { ModelAccessPolicyProvider } from "./model-access-policy.js";
import {
  DEFAULT_SCORING_WEIGHTS,
  type ExecutionPlan,
  type PolicyContext,
  type PolicyEngineConfig,
  type PolicyAuthorizationContext,
  type PolicyAuthorizationDecision,
  type RoutingRule,
  type ScoredCandidate,
  type ScoringWeights,
} from "./types.js";

/** architecture Â§11, verbatim. */
export interface PolicyEngine {
  selectExecutionPlan(req: ExecuteRequest, ctx: PolicyContext): Promise<ExecutionPlan>;
}

const CREATIVITY_TEMPERATURE: Record<"low" | "medium" | "high", number> = {
  low: 0.2,
  medium: 0.5,
  high: 0.9,
};

function resolveTemperature(req: ExecuteRequest): number {
  return CREATIVITY_TEMPERATURE[req.preferences?.creativity ?? "medium"];
}

export interface DefaultPolicyEngineOptions {
  modelRegistry: ModelRegistry;
  healthMonitor: HealthMonitor;
  config?: Poli¶»§q«^