import type { RetryPolicy } from "@ai-gateway/reliability";

/**
 * architecture Â§13.1, verbatim shape. The concrete, ready-to-execute output
 * of the Policy Engine's decision pipeline (Â§13.2). `providers/groq` and
 * `providers/nvidia-nim` never see this type directly â€” the orchestrator
 * (EM-4) is the seam that translates an `ExecutionPlan` into the
 * `NormalizedInvocation` + `ScopedCredential` pair a `ProviderAdapter`
 * actually consumes (see this package's README, "Relationship to
 * orchestrator/streaming").
 */
export interface ExecutionPlan {
  providerId: string;
  modelId: string;
  modelClass: string;
  temperature: number;
  maxOutputTokens: number;
  timeoutMs: number;
  retryPolicy: RetryPolicy;
  streaming: boolean;
  /** Ordered failover chain, pre-computed (architecture Â§13.2 step 5, ADR-005). */
  fallbackPlans: ExecutionPlan[];
}

/**
 * architecture Â§30.3's `StrategyDecision` (`@ai-gateway/strategy-layer`'s
 * own exported type), duplicated here as a small, structurally-compatible
 * local shape â€” same rationale as `RoutingOverrideLike` immediately below:
 * `policy-engine` has no dependency edge onto `strategy-layer` (and, per
 * ADR-0016/ADR-0018, must not gain one â€” `strategy-layer` itself never
 * depends on `policy-engine` either, after ADR-0016's correction, so
 * adding an edge here would create a fresh, needless coupling in a
 * direction this package has never had one), nor onto
 * `capability-registry`/`execution-profile-registry`/`c¶»§q«^