import type {
  ExecuteRequest,
  ExecuteResponse,
  GatewayError,
  TaskType,
} from "@ai-gateway/core-contracts";

/** Safe, declarative branch condition over an earlier successful step's output. */
export interface PipelineCondition {
  sourceStepId: string;
  /** Property path rooted at ["output", "text"] or ["output", "json", ...]. */
  path: string[];
  operator: "exists" | "equals" | "not_equals" | "contains";
  value?: string | number | boolean | null;
}

export interface PipelineStep {
  id: string;
  task: TaskType;
  /** Builds an ordinary ExecuteRequest from successful earlier step outputs. */
  buildInput: (ctx: PipelineContext) => Omit<ExecuteRequest, "task" | "tenant">;
  /** Evaluated before buildInput. A false or unavailable condition records a skip, not a failure. */
  when?: PipelineCondition;
  /** Defaults true. A required execution failure aborts subsequent steps. */
  required?: boolean;
}

export interface ExecutionPipeline {
  id: string;
  tenant: ExecuteRequest["tenant"];
  steps: PipelineStep[];
}

export interface PipelineContext {
  pipelineId: string;
  /** Only successful step responses are exposed to later steps. */
  outputs: Record<string, ExecuteResponse>;
}

export interface PipelineSkippedResult {
  status: "skipped";
  reason: "condition_not_met" | "condition_source_unavailable";
  sourceStepId: string;
  path: string[];
  operator: PipelineCondition["operator"];
}

export interface PipelineResult {
  pipelineId: string;
  /** Every reached step: success, GatewayError, or an intentional conditional skip. */
  stepResults: Record<string, ExecuteResponse | GatewayError | PipelineSkippedResult>;
  /** Sum of successful steps' already-recorded usage costs; skipped/failed steps add nothing. */
  totalCostUsd: number;
  /** Wall-clock duration of the pipeline. */
  totalLatencyMs: number;
  /** False only when cancellation or a required step failure aborts remaining steps. */
  completed: boolean;
}
