import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { PostgresModelStore } from "@ai-gateway/model-registry";
import { bootstrap } from "@ai-gateway/gateway-runtime";
import { createHttpServer } from "./http/server.js";
import { registerGracefulShutdown } from "./lifecycle.js";
import { GatewayServerConfigError, loadServerConfigFromEnv } from "./server-config.js";

/**
 * The one process entrypoint (`package.json`'s `start` script: `node
 * dist/index.js`). Deliberately thin — every real decision (what gets
 * constructed, how it's wired) lives in `bootstrap.ts`; this file's only
 * job is startup-validation ordering (config, then bootstrap, then
 * listen) and top-level failure handling, per this milestone's
 * "Configuration... fail-fast behavior for invalid configuration" and
 * "no silent configuration failures" requirements: any failure at any of
 * these three stages is logged to `stderr` and exits non-zero rather than
 * starting a server in a half-initialized state.
 */
async function main(): Promise<void> {
  const serverConfig = loadServerConfigFromEnv();

  if (!process.env.GATEWAY_API_KEYS_JSON && process.env.GATEWAY_ALLOW_DEV_DEFAULTS === "true") {
    console.warn(
      "[gateway-server] GATEWAY_ALLOW_DEV_DEFAULTS=true and no GATEWAY_API_KEYS_JSON set: " +
        'starting with a single, well-known, INSECURE development API key ("dev-local-only-insecure-key"). ' +
        "Never use this in a reachable or production deployment.",
    );
  }

  const pool =
    serverConfig.modelRegistry.storage === "postgres"
      ? new Pool({
          connectionString: serverConfig.modelRegistry.databaseUrl,
          max: serverConfig.modelRegistry.poolMax,
        })
      : undefined;
  try {
    if (pool) {
      await pool.query("SELECT 1");
      // Fail before listen if the explicit migration has not been applied.
      await pool.query(
        "SELECT provider_id, model_id, descriptor, revision, updated_at FROM runtimeos_model_regi...[truncated]