import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { PostgresModelStore } from "@ai-gateway/model-registry";
import { PostgresIdentityStore } from "@ai-gateway/middleware";
import { PostgresVersionedConfigStore } from "@ai-gateway/config";
import {
  AesGcmEncryptor,
  EnvelopeEncryptor,
  PostgresCredentialStore,
  VaultTransitKeyEncryptionProvider,
  PostgresBudgetLedger,
  PostgresAgentRunStore,
  bootstrap,
} from "@ai-gateway/gateway-runtime";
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

  const needsBudgetLedger =
    Boolean(serverConfig.budgetPolicies?.length) ||
    serverConfig.budgetEnforcementMode === "enforcing" ||
    Boolean(process.env.DATABASE_URL);
  const databaseUrl =
    process.env.DATABASE_URL ??
    serverConfig.identityStore?.databaseUrl ??
    serverConfig.modelRegistry.databaseUrl;
  if (needsBudgetLedger && !databaseUrl) {
    throw new Error("DATABASE_URL is required for durable budget accounting and usage reporting.");
  }
  const needsPostgres =
    serverConfig.modelRegistry.storage === "postgres" ||
    serverConfig.credentialStore.storage === "postgres" ||
    serverConfig.identityStore?.storage === "postgres" ||
    serverConfig.configStore.storage === "postgres" ||
    needsBudgetLedger;
  const pool = needsPostgres
    ? new Pool({
        connectionString: databaseUrl,
        max: Math.max(serverConfig.identityStore?.poolMax ?? 0, serverConfig.modelRegistry.poolMax),
      })
    : undefined;
  try {
    if (pool) {
      await pool.query("SELECT 1");
      await pool.query("SELECT request_id FROM runtimeos_budget_usage LIMIT 0");
      // The table is migration-managed; startup verifies it but never mutates schema.
    }
    if (pool && serverConfig.modelRegistry.storage === "postgres") {
      // Fail before listen if the explicit model-registry migration has not been applied.
      await pool.query(
        "SELECT provider_id, model_id, descriptor, revision, updated_at FROM runtimeos_model_registry LIMIT 0",
      );
    }
    if (pool && serverConfig.credentialStore.storage === "postgres") {
      // Fail before listen if the explicit credential-store migration has not been applied.
      await pool.query("SELECT row_id FROM runtimeos.runtimeos_credentials LIMIT 0");
    }
    if (pool && serverConfig.identityStore?.storage === "postgres") {
      // Fail before listen if the explicit principal/credential migration has not been applied.
      await pool.query("SELECT principal_id FROM runtimeos_principals LIMIT 0");
      await pool.query("SELECT key_id FROM runtimeos_gateway_keys LIMIT 0");
      await pool.query("SELECT grant_id, revoked_at FROM runtimeos_principal_grants LIMIT 0");
    }
    const modelStore =
      pool && serverConfig.modelRegistry.storage === "postgres"
        ? new PostgresModelStore({
            query: async <Row = Record<string, unknown>>(
              text: string,
              values?: readonly unknown[],
            ) => {
              const result = await pool.query(text, values ? [...values] : undefined);
              return { rows: result.rows as Row[], rowCount: result.rowCount };
            },
          })
        : undefined;
    const credentialStore =
      pool && serverConfig.credentialStore.storage === "postgres"
        ? new PostgresCredentialStore({
            query: async <Row = Record<string, unknown>>(
              text: string,
              values?: readonly unknown[],
            ) => {
              const result = await pool.query(text, values ? [...values] : undefined);
              return { rows: result.rows as Row[], rowCount: result.rowCount };
            },
          })
        : undefined;
    const identityStore =
      pool && serverConfig.identityStore?.storage === "postgres"
        ? new PostgresIdentityStore(
            {
              query: async <Row = Record<string, unknown>>(
                text: string,
                values?: readonly unknown[],
              ) => {
                const result = await pool.query(text, values ? [...values] : undefined);
                return { rows: result.rows as Row[], rowCount: result.rowCount };
              },
            },
            serverConfig.identityStore.pepper!,
          )
        : undefined;
    let credentialEncryptor: EnvelopeEncryptor | AesGcmEncryptor | undefined;
    if (serverConfig.credentialEncryption.provider === "vault-transit") {
      const vaultKeyProvider = new VaultTransitKeyEncryptionProvider({
        address: serverConfig.credentialEncryption.address,
        token: serverConfig.credentialEncryption.token,
        keyName: serverConfig.credentialEncryption.keyName,
        namespace: serverConfig.credentialEncryption.namespace,
        allowInsecureHttp: serverConfig.credentialEncryption.allowInsecureHttp,
      });
      // Validate real encrypt/decrypt permissions before bootstrap or listen.
      // Configuration presence alone is not proof that Vault is usable.
      await vaultKeyProvider.verifyAvailability();
      credentialEncryptor = new EnvelopeEncryptor(vaultKeyProvider);
    } else if (serverConfig.credentialEncryption.provider === "static-aes") {
      credentialEncryptor = new AesGcmEncryptor(
        Buffer.from(serverConfig.credentialEncryption.keyBase64, "base64"),
      );
    }
    const configSource =
      pool && serverConfig.configStore.storage === "postgres"
        ? new PostgresVersionedConfigStore(
            {
              query: async <Row = Record<string, unknown>>(
                text: string,
                values?: readonly unknown[],
              ) => {
                const result = await pool.query(text, values ? [...values] : undefined);
                return { rows: result.rows as Row[], rowCount: result.rowCount };
              },
            },
            serverConfig.configStore.configKey,
            serverConfig.configStore.pollIntervalMs,
          )
        : undefined;
    if (configSource) {
      // Fail before listen if the explicit versioned-config migrations or
      // initial operator-approved active version are missing.
      await pool!.query("SELECT event_id FROM runtimeos_config_events LIMIT 0");
      await configSource.read();
    }
    const durableBudgetLedger = pool
      ? new PostgresBudgetLedger({
          query: async <Row = Record<string, unknown>>(
            text: string,
            values?: readonly unknown[],
          ) => {
            const result = await pool!.query(text, values ? [...values] : []);
            return { rows: result.rows as Row[], rowCount: result.rowCount };
          },
        })
      : undefined;
    const agentRunStore = pool
      ? new PostgresAgentRunStore({
          query: async <Row = Record<string, unknown>>(
            text: string,
            values?: readonly unknown[],
          ) => {
            const result = await pool!.query(text, values ? [...values] : []);
            return { rows: result.rows as Row[], rowCount: result.rowCount };
          },
        })
      : undefined;
    if (pool) {
      // Durable agent recovery is enabled whenever this host has a PostgreSQL pool.
      // Startup fails closed until the explicit R-38 migration has been applied.
      await pool.query("SELECT run_id, tenant_id, workspace_id, principal_id, revision, checkpoint FROM runtimeos_agent_runs LIMIT 0");
    }
    const app = await bootstrap(serverConfig, {
      modelStore,
      credentialStore,
      credentialEncryptor,
      identityStore,
      configSource,
      durableBudgetLedger,
      agentRunStore,
    });
    const server = createHttpServer(app);

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(serverConfig.http.port, serverConfig.http.host, () => {
        server.removeListener("error", reject);
        resolve();
      });
    });

    app.telemetry.log("info", "gateway_server.started", {
      host: serverConfig.http.host,
      port: serverConfig.http.port,
    });

    registerGracefulShutdown(server, app.telemetry, {
      closeResources: async () => {
        await app.close();
        await pool?.end();
      },
    });
  } catch (error) {
    await pool?.end();
    throw error;
  }
}

const isDirectExecution =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];

/* c8 ignore start -- exercised only by an actual `node dist/index.js` process spawn, not by unit tests importing this module (see vitest.config.ts's exclusion of this file, and this package's README, Testing strategy). */
if (isDirectExecution) {
  main().catch((error: unknown) => {
    if (error instanceof GatewayServerConfigError) {
      console.error(`[gateway-server] Invalid configuration: ${error.message}`);
    } else {
      console.error("[gateway-server] Fatal startup error:", error);
    }
    process.exit(1);
  });
}
/* c8 ignore stop */

export { main };
