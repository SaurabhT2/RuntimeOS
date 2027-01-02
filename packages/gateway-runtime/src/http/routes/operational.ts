import type { ServerResponse } from "node:http";
import type { GatewayApp } from "../../bootstrap.js";
import { sendJson } from "../respond.js";

/** Process liveness: no provider or database dependency is contacted. */
export function handleLiveness(res: ServerResponse): void {
  sendJson(res, 200, { status: "alive" });
}

/**
 * Application readiness: the handler is reachable only after bootstrap()
 * has completed and the HTTP server has begun accepting requests. External
 * provider health is intentionally reported separately by /v1/health.
 */
export function handleReadiness(res: ServerResponse, app: GatewayApp): void {
  const ready = Boolean(app.orchestrator && app.auth && app.pipelineOrchestrator);
  sendJson(res, ready ? 200 : 503, { status: ready ? "ready" : "not_ready" });
}
