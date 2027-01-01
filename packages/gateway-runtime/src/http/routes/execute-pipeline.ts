import type { IncomingMessage, ServerResponse } from "node:http";
import {
  isGatewayError,
  type ExecuteResponse,
  type GatewayError,
} from "@ai-gateway/core-contracts";
import { resolveAuthenticatedTenant } from "@ai-gateway/middleware";
import type { PipelineResult } from "@ai-gateway/pipeline-orchestrator";
import type { GatewayApp } from "../../bootstrap.js";
import { extractApiKey } from "../auth-header.js";
import { readJsonBody } from "../read-body.js";
import { sendError, sendJson } from "../respond.js";
import { validatePipelineRequest } from "../validate-pipeline-request.js";
import { toPolicyAuthorizationContext } from "../../policy-authorization.js";

function serializePipelineResult(result: PipelineResult): unknown {
  const stepResults: Record<string, ExecuteResponse | ReturnType<GatewayError["toJSON"]>> = {};
  for (const [stepId, outcome] of Object.entries(result.stepResults)) {
    stepResults[stepId] = isGatewayError(outcome) ? outcome.toJSON() : outcome;
  }
  return { ...result, stepResults };
}

export async function handleExecutePipeline(
  req: IncomingMessage,
  res: ServerResponse,
  app: GatewayApp,
): Promise<void> {
  try {
    const rawBody = await readJsonBody(req);
    const pipeline = validatePipelineRequest(rawBody);
    const apiKey = extractApiKey(req);

    const auth = await app.auth.authenticateAsync(apiKey, pipeline.tenant);
    const tenant = resolveAuthenticatedTenant(pipeline.tenant, auth.tenant);
    app.auth.authorizeExecution(auth, tenant);
    await app.rateLimit.checkOrThrow(tenant);

    const result = await app.pipelineOrchestrator.executePipeline(
      {
        ...pipeline,
        tenant,
      },
      undefined,
      toPolicyAuthorizationContext(auth, tenant),
    );
    sendJson(res, 200, serializePipelineResult(result));
  } catch (error) {
    sendError(res, error);
  }
}
