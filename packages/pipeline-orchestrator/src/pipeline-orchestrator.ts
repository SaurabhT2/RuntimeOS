import { GatewayError, isGatewayError, type ExecuteResponse } from "@ai-gateway/core-contracts";
import type { ExecutionOrchestrator } from "@ai-gateway/orchestrator";
import type {
  ExecutionPipeline,
  PipelineCondition,
  PipelineContext,
  PipelineResult,
  PipelineStep,
} from "./types.js";

type ExecutionAuthorizationContext = NonNullable<Parameters<ExecutionOrchestrator["execute"]>[1]>;

export interface PipelineOrchestratorOptions {
  /** The same governed ExecutionOrchestrator used by single-request execution. */
  orchestrator: ExecutionOrchestrator;
  /** Mandatory platform-wide cap; counts every declared step, including conditional steps. */
  maxSteps?: number;
}

type ConditionOutcome = "matched" | "not_matched" | "source_unavailable";

function evaluateCondition(condition: PipelineCondition, ctx: PipelineContext): ConditionOutcome {
  if (!Object.prototype.hasOwnProperty.call(ctx.outputs, condition.sourceStepId)) {
    return "source_unavailable";
  }
  const source = ctx.outputs[condition.sourceStepId];
  if (!source) return "source_unavailable";

  let current: unknown = source;
  for (const segment of condition.path) {
    if (
      current === null ||
      typeof current !== "object" ||
      !Object.prototype.hasOwnProperty.call(current, segment)
    ) {
      return "not_matched";
    }
    current = (current as Record<string, unknown>)[segment];
  }

  switch (condition.operator) {
    case "exists":
      return "matched";
    case "equals":
      return current === condition.value ? "matched" : "not_matched";
    case "not_equals":
      return current !== condition.value ? "matched" : "not_matched";
    case "contains":
      if (typeof current === "string") {
        return current.includes(String(condition.value)) ? "matched" : "not_matched";
      }
      if (Array.isArray(current)) {
        return current.includes(condition.value) ? "matched" : "not_matched";
      }
      return "not_matched";
  }
}

/**
 * Executes steps sequentially through the same ExecutionOrchestrator.execute()
 * used by the single-request path. Each executed step therefore re-enters
 * authorization, policy, strategy/budget enforcement, credential resolution,
 * provider selection, retries and usage accounting independently.
 */
export class DefaultPipelineOrchestrator {
  private readonly orchestrator: ExecutionOrchestrator;
  private readonly maxSteps: number;

  constructor(options: PipelineOrchestratorOptions) {
    this.orchestrator = options.orchestrator;
    this.maxSteps = options.maxSteps ?? 20;
  }

  async executePipeline(
    pipeline: ExecutionPipeline,
    signal?: AbortSignal,
    authorization?: ExecutionAuthorizationContext,
  ): Promise<PipelineResult> {
    if (pipeline.steps.length > this.maxSteps) {
      throw new GatewayError(
        "INVALID_TASK",
        `Pipeline "${pipeline.id}" has ${pipeline.steps.length} steps, exceeding the platform's maxSteps limit of ${this.maxSteps}.`,
        false,
        { pipelineId: pipeline.id, stepCount: pipeline.steps.length, maxSteps: this.maxSteps },
      );
    }

    const startedAt = Date.now();
    let ctx: PipelineContext = {
      pipelineId: pipeline.id,
      outputs: Object.create(null) as Record<string, ExecuteResponse>,
    };
    const stepResults: PipelineResult["stepResults"] = Object.create(null) as PipelineResult["stepResults"];
    let totalCostUsd = 0;
    let completed = true;

    for (const step of pipeline.steps) {
      if (signal?.aborted) {
        completed = false;
        break;
      }

      if (step.when) {
        const condition = evaluateCondition(step.when, ctx);
        if (condition !== "matched") {
          stepResults[step.id] = {
            status: "skipped",
            reason:
              condition === "source_unavailable"
                ? "condition_source_unavailable"
                : "condition_not_met",
            sourceStepId: step.when.sourceStepId,
            path: step.when.path,
            operator: step.when.operator,
          };
          continue;
        }
      }

      const outcome = await this.runStep(pipeline, step, ctx, authorization);
      stepResults[step.id] = outcome;

      if (isGatewayError(outcome)) {
        if (step.required ?? true) {
          completed = false;
          break;
        }
        continue;
      }

      totalCostUsd += outcome.usage.estimatedCostUsd;
      ctx = { ...ctx, outputs: { ...ctx.outputs, [step.id]: outcome } };
    }

    return {
      pipelineId: pipeline.id,
      stepResults,
      totalCostUsd,
      totalLatencyMs: Date.now() - startedAt,
      completed,
    };
  }

  private async runStep(
    pipeline: ExecutionPipeline,
    step: PipelineStep,
    ctx: PipelineContext,
    authorization?: ExecutionAuthorizationContext,
  ): Promise<ExecuteResponse | GatewayError> {
    try {
      const input = step.buildInput(ctx);
      return await this.orchestrator.execute(
        {
          ...input,
          task: step.task,
          tenant: pipeline.tenant,
        },
        authorization,
      );
    } catch (error) {
      if (isGatewayError(error)) return error;
      return new GatewayError(
        "INTERNAL_ERROR",
        error instanceof Error ? error.message : "Unknown pipeline step failure.",
        false,
        { pipelineId: pipeline.id, stepId: step.id },
      );
    }
  }
}
