import { GatewayError, isGatewayError, type ExecuteResponse } from "@ai-gateway/core-contracts";
import type { ExecutionOrchestrator } from "@ai-gateway/orchestrator";
import type { ExecutionPipeline, PipelineContext, PipelineResult, PipelineStep } from "./types.js";

type ExecutionAuthorizationContext = NonNullable<Parameters<ExecutionOrchestrator["execute"]>[1]>;

export interface PipelineOrchestratorOptions {
  /**
   * The *same*, unmodified `ExecutionOrchestrator` every other caller in
   * this platform uses (architecture §41.1: "reuses the existing
   * execution flow ... does not duplicate policy, provider, or retry
   * logic"). This package calls only `.execute()` — never a provider
   * adapter, `PolicyEngine`, or `AIStrategyLayer` directly.
   */
  orchestrator: ExecutionOrchestrator;
  /**
   * architecture ADR-014 (§46): a mandatory, platform-configured hard cap
   * on `pipeline.steps.length`, enforced *before* any step executes.
   * Defaults to `20` — this package's own documented, conservative
   * default (ADR-014 says "e.g., 20", not a fixed number); a deployment
   * that wants a different platform-wide cap sets this at construction
   * time, not per-pipeline (ADR-014: mandatory, not a per-request
   * opt-out).
   */
  maxSteps?: number;
}

/**
 * architecture §41: Multi-Step Execution Pipelines. Sequences ordinary
 * `ExecuteRequest`s through the existing `ExecutionOrchestrator.execute()`
 * — the *same* Strategy Layer → Policy Engine → Ex���q�^