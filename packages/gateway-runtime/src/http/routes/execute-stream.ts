import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ExecuteRequest } from "@ai-gateway/core-contracts";
import { resolveAuthenticatedTenant } from "@ai-gateway/middleware";
import { encodeSseChunk } from "@ai-gateway/streaming";
import type { GatewayApp } from "../../bootstrap.js";
import { readJsonBody } from "../read-body.js";
import { sendError, toErrorResponseBody } from "../respond.js";
import { extractApiKey } from "../auth-header.js";
import { validateExecuteRequest } from "../validate-request.js";
import { toPolicyAuthorizationContext } from "../../policy-authorization.js";

export async function handleExecuteStream(
  req: IncomingMessage,
  res: ServerResponse,
  app: GatewayApp,
): Promise<void> {
  let requestId: string | undefined;
  try {
    const rawBody = await readJsonBody(req);
    const body = validateExecuteRequest(rawBody);
    const apiKey = extractApiKey(req);

    const auth = await app.auth.authenticateAsync(apiKey, body.tenant);
    const tenant = resolveAuthenticatedTenant(body.tenant, auth.tenant);
    app.auth.authorizeExecution(auth, tenant);
    await app.rateLimit.checkOrThrow(tenant);

    requestId = body.requestId ?? randomUUID();
    const request: ExecuteRequest = {
      ...body,
      tenant,
      requestId,
      constraints: { ...body.constraints, streaming: true },
    };

    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    });
    res.flushHeaders?.();

    const activeRequestId = requestId;
    let cancelled = false;
    const onClose = () => {
      if (cancelled) return;
      cancelled = true;
      app.orchestrator.cancel(activeRequestId);
    };
    const onError = (error: Error) => {
      if (error.message === "aborted") onClose();
    };
    req.on("close", onClose);
    req.on("error", onError);

    try {
      for await (const chunk of app.orchestrator.executeStream(
        request,
        toPolicyAuthorizationContext(auth, tenant),
      )) {
        res.write(encodeSseChunk(chunk));
        if (chunk.done) break;
      }
    } finally {
      req.removeListener("close", onClose);
      req.removeListener("error", onError);
    }
    res.end();
  } catch (error) {
    if (res.headersSent) {
      const { body } = toErrorResponseBody(error);
      res.write(`data: ${JSON.stringify(body)}\n\n`);
      res.end();
      return;
    }
    sendError(res, error);
  }
}
