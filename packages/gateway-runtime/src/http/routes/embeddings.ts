import type { IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { GatewayError } from "@ai-gateway/core-contracts";
import { resolveAuthenticatedTenant } from "@ai-gateway/middleware";
import type { GatewayApp } from "../../bootstrap.js";
import { toPolicyAuthorizationContext } from "../../policy-authorization.js";
import { extractApiKey } from "../auth-header.js";
import { readJsonBody } from "../read-body.js";
import { sendError, sendJson } from "../respond.js";

const requestSchema = z
  .object({
    input: z.union([
      z.string().min(1).max(32_000),
      z.array(z.string().min(1).max(32_000)).min(1).max(256),
    ]),
    tenant: z.object({
      organizationId: z.string().min(1),
      workspaceId: z.string().optional(),
      projectId: z.string().optional(),
      userId: z.string().optional(),
    }),
  })
  .strict();

export async function handleEmbeddings(
  req: IncomingMessage,
  res: ServerResponse,
  app: GatewayApp,
): Promise<void> {
  try {
    const parsed = requestSchema.safeParse(await readJsonBody(req));
    if (!parsed.success) {
      throw new GatewayError(
        "INVALID_SCHEMA",
        "Malformed embedding request: " +
          parsed.error.issues.map((issue) => issue.message).join("; "),
        false,
        { issues: parsed.error.issues },
      );
    }
    const auth = await app.auth.authenticateAsync(extractApiKey(req), parsed.data.tenant);
    const tenant = resolveAuthenticatedTenant(parsed.data.tenant, auth.tenant);
    app.auth.authorizeExecution(auth, tenant);
    await app.rateLimit.checkOrThrow(tenant);

    const input = typeof parsed.data.input === "string" ? [parsed.data.input] : parsed.data.input;
    const headerRequestId = req.headers["x-request-id"];
    const requestId =
      typeof headerRequestId === "string" && headerRequestId.trim()
        ? headerRequestId.trim().slice(0, 128)
        : randomUUID();
    const result = await app.embeddingExecutor.execute(
      input,
      tenant,
      toPolicyAuthorizationContext(auth, tenant),
      requestId,
    );
    sendJson(res, 200, {
      object: "list",
      requestId,
      model: result.modelId,
      providerId: result.providerId,
      dimensions: result.dimensions,
      data: result.embeddings.map((embedding, index) => ({
        object: "embedding",
        index,
        embedding,
      })),
    });
    app.telemetry.recordMetric("gateway.embeddings.request", 1, {
      providerId: result.providerId,
    });
  } catch (error) {
    sendError(res, error);
  }
}
