import { GatewayError, taskTypeSchema, type ExecuteRequest } from "@ai-gateway/core-contracts";
import type {
  ExecutionPipeline,
  PipelineContext,
  PipelineStep,
} from "@ai-gateway/pipeline-orchestrator";
import { z } from "zod";

const conditionValueSchema = z.union([z.string(), z.number().finite(), z.boolean(), z.null()]);

const pipelineConditionWireSchema = z
  .object({
    sourceStepId: z.string().min(1),
    path: z
      .array(
        z
          .string()
          .min(1)
          .refine((segment) => !["__proto__", "prototype", "constructor"].includes(segment)),
      )
      .min(2)
      .max(8)
      .refine(
        (path) =>
          path[0] === "output" && ((path[1] === "text" && path.length === 2) || path[1] === "json"),
        "condition path must start at output.text or output.json",
      ),
    operator: z.enum(["exists", "equals", "not_equals", "contains"]),
    value: conditionValueSchema.optional(),
  })
  .superRefine((condition, ctx) => {
    if (condition.operator === "exists" && condition.value !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "exists conditions must not include value",
        path: ["value"],
      });
    }
    if (condition.operator !== "exists" && condition.value === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${condition.operator} conditions require a scalar value`,
        path: ["value"],
      });
    }
  });

const pipelineStepWireSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .refine(
        (id) => !["__proto__", "prototype", "constructor"].includes(id),
        "step id must not be a reserved object-property name",
      ),
    task: taskTypeSchema,
    input: z
      .object({
        text: z.string().optional(),
        context: z.record(z.unknown()).optional(),
      })
      .optional(),
    inputFrom: z.string().optional(),
    when: pipelineConditionWireSchema.optional(),
    required: z.boolean().optional(),
  })
  .refine((step) => (step.input !== undefined) !== (step.inputFrom !== undefined), {
    message: "each pipeline step must supply exactly one of `input` or `inputFrom`",
  });

const pipelineWireSchema = z.object({
  id: z.string().min(1),
  tenant: z.object({
    organizationId: z.string().min(1),
    workspaceId: z.string().optional(),
    projectId: z.string().optional(),
    userId: z.string().optional(),
  }),
  steps: z.array(pipelineStepWireSchema).min(1),
});

function buildInputFor(
  step: z.infer<typeof pipelineStepWireSchema>,
): (ctx: PipelineContext) => Omit<ExecuteRequest, "task" | "tenant"> {
  if (step.input) {
    const input = step.input;
    return () => ({ input });
  }
  const sourceStepId = step.inputFrom!;
  return (ctx: PipelineContext) => {
    const sourceOutput = ctx.outputs[sourceStepId];
    if (!sourceOutput) {
      throw new GatewayError(
        "INVALID_TASK",
        `Step "${step.id}"'s inputFrom ("${sourceStepId}") has no successful output to read.`,
        false,
        { stepId: step.id, inputFrom: sourceStepId },
      );
    }
    return {
      input: { text: sourceOutput.output.text ?? JSON.stringify(sourceOutput.output.json) },
    };
  };
}

export function validatePipelineRequest(body: unknown): ExecutionPipeline {
  const parsed = pipelineWireSchema.safeParse(body);
  if (!parsed.success) {
    throw new GatewayError(
      "INVALID_SCHEMA",
      `Malformed pipeline request: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`,
      false,
      { issues: parsed.error.issues },
    );
  }

  const stepIds = new Set(parsed.data.steps.map((step) => step.id));
  if (stepIds.size !== parsed.data.steps.length) {
    throw new GatewayError("INVALID_SCHEMA", "Every pipeline step must have a unique id.", false);
  }

  const priorStepIds = new Set<string>();
  for (const step of parsed.data.steps) {
    if (step.inputFrom && !priorStepIds.has(step.inputFrom)) {
      const referenceType = stepIds.has(step.inputFrom)
        ? "does not precede this step"
        : "is unknown";
      throw new GatewayError(
        "INVALID_SCHEMA",
        `Step "${step.id}"'s inputFrom ("${step.inputFrom}") ${referenceType}.`,
        false,
      );
    }
    if (step.when && !priorStepIds.has(step.when.sourceStepId)) {
      const referenceType = stepIds.has(step.when.sourceStepId)
        ? "does not precede this step"
        : "is unknown";
      throw new GatewayError(
        "INVALID_SCHEMA",
        `Step "${step.id}"'s condition source ("${step.when.sourceStepId}") ${referenceType}.`,
        false,
      );
    }
    priorStepIds.add(step.id);
  }

  const steps: PipelineStep[] = parsed.data.steps.map((step) => ({
    id: step.id,
    task: step.task,
    buildInput: buildInputFor(step),
    when: step.when,
    required: step.required,
  }));

  return { id: parsed.data.id, tenant: parsed.data.tenant, steps };
}
