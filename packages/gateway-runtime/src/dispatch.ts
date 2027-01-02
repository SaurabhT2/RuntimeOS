import type { IncomingMessage, ServerResponse } from "node:http";
import type { GatewayApp } from "./bootstrap.js";
import { Router } from "./router.js";
import { handleExecute } from "./http/routes/execute.js";
import { handleEmbeddings } from "./http/routes/embeddings.js";
import { handleExecuteStream } from "./http/routes/execute-stream.js";
import { handleExecutePipeline } from "./http/routes/execute-pipeline.js";
import { handleHealth } from "./http/routes/health.js";
import { handleLiveness, handleReadiness } from "./http/routes/operational.js";
import { handleUsage, handleUsageSummary } from "./http/routes/usage.js";
import { sendError } from "./http/respond.js";

/** Registers the gateway's fixed HTTP routes against one GatewayApp. */
export function buildGatewayRouter(app: GatewayApp): Router {
  const router = new Router();
  router.register("POST", "/v1/execute", (req, res) => handleExecute(req, res, app));
  router.register("POST", "/v1/embeddings", (req, res) => handleEmbeddings(req, res, app));
  router.register("POST", "/v1/execute/stream", (req, res) => handleExecuteStream(req, res, app));
  router.register("POST", "/v1/execute/pipeline", (req, res) =>
    handleExecutePipeline(req, res, app),
  );
  router.register("GET", "/v1/health", (req, res) => handleHealth(req, res, app));
  router.register("GET", "/live", (_req, res) => handleLiveness(res));
  router.register("GET", "/ready", (_req, res) => handleReadiness(res, app));
  router.register("GET", "/v1/usage", (req, res) => handleUsage(req, res, app));
  router.register("GET", "/v1/usage/summary", (req, res) => handleUsageSummary(req, res, app));
  return router;
}

/** Dispatches a request through the shared router and standard error backstop. */
export async function dispatchGatewayRequest(
  router: Router,
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
): Promise<void> {
  const method = req.method ?? "GET";
  const handler = router.match(method, path);
  if (handler) {
    try {
      await handler(req, res);
    } catch (error: unknown) {
      if (!res.headersSent) sendError(res, error);
      else if (!res.writableEnded) res.end();
    }
    return;
  }
  if (router.hasPath(path)) {
    res.writeHead(405, { "content-type": "application/json; charset=utf-8", allow: "GET, POST" });
    res.end(JSON.stringify({ error: { message: `Method ${method} not allowed for ${path}.` } }));
    return;
  }
  res.writeHead(404, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error: { message: `No route for ${method} ${path}.` } }));
}
