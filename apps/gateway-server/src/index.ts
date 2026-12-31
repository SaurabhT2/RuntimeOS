import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { PostgresModelStore } from "@ai-gateway/model-registry";
import { PostgresIdentityStore } from "@ai-gateway/middleware";
import {
  AesGcmEncryptor,
  EnvelopeEncryptor,
  PostgresCredentialStore,
  VaultTransitKeyEncryptionProvider,
  bootstrap,
} from "@ai-gateway/gateway-runtime";
import { createHttpServer } from "./http/server.js";
import { registerGracefulShutdown } from "./lifecycle.js";
import { GatewayServerConfigError, loadServerConfigFromEnv } from "./server-config.js";

/**
 * The one process entrypoint (`package.json`'s `start` script: `node
 * dist/index.js`). Deliberately thin â€” every real decision (what gets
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
        'st¶»§q«^