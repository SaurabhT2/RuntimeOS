import { Pool } from "pg";
import { PostgresIdentityStore } from "@ai-gateway/middleware";
import { PostgresVersionedConfigStore } from "@ai-gateway/config";
import {
  bootstrap,
  buildGatewayRouter,
  type GatewayApp,
  type Router,
  PostgresBudgetLedger,
  PostgresAgentRunStore,
} from "@ai-gateway/gateway-runtime";
import { loadVercelConfigFromEnv } from "./vercel-config.js";

/**
 * `apps/gateway-server/src/index.ts` calls `bootstrap()` exactly once, at
 * process start, before `.listen()` opens the socket — every request
 * afterward reuses that one `GatewayApp`. There is no process-start
 * moment here: Vercel invokes an exported request handler per request
 * inside a platform-managed execution environment, and (per EM-5.5's
 * approved architecture, §4/§9) *may* reuse that environment, its module
 * scope, and any objects held in it, across multiple invocations on the
 * same warm instance — or may not, on a cold start or a new instance.
 *
 * This lazily bootstraps on the *first* invocation a given instance
 * handles, then caches both the resulting `GatewayApp` and its
 * `buildGatewayRouter(app)` route table in module scope, so every later
 * invocation on that same warm instance reuses the identical `GatewayApp`
 * (same `orchestrator`, same in-memory rate-limit/cache/circuit-breaker
 * state, same adapters) *and* skips rebuilding the route table on every
 * request — the closest a platform-managed instance can get to
 * "`bootstrap()`/route registration run once per running process,"
 * without ever calling `.listen()` or owning the process itself. A cold
 * start or a new concurrent instance runs this again independently; see
 * this app's README, "In-memory state and multiple instances," for the
 * consequence (the same one EM-5.5's architecture review, Finding 4,
 * already flags for the existing Node/container deployment under
 * horizontal scaling — not a new limitation this adapter introduces).
 *
 * `instrumentationName`/`defaultActor` are passed explicitly here (rather
 * than relying on `bootstrap()`'s defaults, which preserve
 * `apps/gateway-server`'s original identity) so this app's telemetry
 * spans and credential-audit log entries are attributable to
 * `apps/vercel-adapter`, not to the Node deployment.
 *
 * Deliberately a pair of bare module-level variables, not a class or a
 * dependency-injection container: matching `bootstrap()`'s own "a
 * sequencing function, not a class hierarchy" precedent, extended to this
 * one piece of Vercel-specific caching glue that has no equivalent in
 * `apps/gateway-server` at all (that app's process-lifetime *is* its
 * cache).
 */
let appPromise: Promise<GatewayApp> | undefined;
let cachedRouter: Router | undefined;
let identityPool: Pool | undefined;

export interface WarmInstance {
  app: GatewayApp;
  router: Router;
}

export async function getWarmInstance(): Promise<WarmInstance> {
  if (!appPromise) {
    // `async` here isn't just style: if `loadVercelConfigFromEnv()` throws
    // synchronously (e.g. a missing required environment variable), that
    // throw happens while evaluating `bootstrap(...)`'s argument. Inside a
    // plain (non-async) function, that exception would escape as a raw
    // synchronous throw instead of a rejected `Promise<GatewayApp>` —
    // breaking any caller that (correctly, per this function's return
    // type) only wraps the *returned promise* in error handling, not the
    // call to this function itself. `api/v1/[...path].ts` does exactly
    // that. Declaring this function `async` guarantees every code path
    // below, synchronous or not, always surfaces as a rejection.
    appPromise = (async () => {
      const runtimeConfig = loadVercelConfigFromEnv();
      const usePostgresIdentity = runtimeConfig.identityStore?.storage === "postgres";
      const usePostgresConfig = runtimeConfig.configStore?.storage === "postgres";
      const needsBudgetLedger =
        Boolean(runtimeConfig.budgetPolicies?.length) ||
        runtimeConfig.budgetEnforcementMode === "enforcing" ||
        Boolean(process.env.DATABASE_URL);
      let durableBudgetLedger: PostgresBudgetLedger | undefined;
      const databaseUrl = runtimeConfig.identityStore?.databaseUrl ?? process.env.DATABASE_URL;
      if (needsBudgetLedger && !databaseUrl) {
        throw new Error(
          "DATABASE_URL is required for durable budget accounting and usage reporting.",
        );
      }
      if (usePostgresIdentity || usePostgresConfig || needsBudgetLedger) {
        identityPool = new Pool({
          connectionString: databaseUrl,
          max: runtimeConfig.identityStore?.poolMax ?? 10,
        });
        await identityPool.query("SELECT 1");
        await identityPool.query("SELECT request_id FROM runtimeos_budget_usage LIMIT 0");
        // A PostgreSQL-backed warm instance uses durable, tenant-scoped agent checkpoints.
        await identityPool.query("SELECT run_id, tenant_id, workspace_id, principal_id, revision, checkpoint FROM runtimeos_agent_runs LIMIT 0");
        durableBudgetLedger = new PostgresBudgetLedger({
          query: async <Row = Record<string, unknown>>(
            text: string,
            values?: readonly unknown[],
          ) => {
            const result = await identityPool!.query(text, values ? [...values] : []);
            return { rows: result.rows as Row[], rowCount: result.rowCount };
          },
        });
        if (usePostgresIdentity) {
          await identityPool.query("SELECT principal_id FROM runtimeos_principals LIMIT 0");
          await identityPool.query("SELECT key_id FROM runtimeos_gateway_keys LIMIT 0");
          await identityPool.query(
            "SELECT grant_id, revoked_at FROM runtimeos_principal_grants LIMIT 0",
          );
        }
      }
      const agentRunStore = identityPool
        ? new PostgresAgentRunStore({
            query: async <Row = Record<string, unknown>>(
              text: string,
              values?: readonly unknown[],
            ) => {
              const result = await identityPool!.query(text, values ? [...values] : []);
              return { rows: result.rows as Row[], rowCount: result.rowCount };
            },
          })
        : undefined;
      const identityStore =
        identityPool && runtimeConfig.identityStore?.storage === "postgres"
          ? new PostgresIdentityStore(
              {
                query: async <Row = Record<string, unknown>>(
                  text: string,
                  values?: readonly unknown[],
                ) => {
                  const result = await identityPool!.query(text, values ? [...values] : undefined);
                  return { rows: result.rows as Row[], rowCount: result.rowCount };
                },
              },
              runtimeConfig.identityStore.pepper!,
            )
          : undefined;
      const configSource =
        usePostgresConfig && identityPool && runtimeConfig.configStore
          ? new PostgresVersionedConfigStore(
              {
                query: async <Row = Record<string, unknown>>(
                  text: string,
                  values?: readonly unknown[],
                ) => {
                  const result = await identityPool!.query(text, values ? [...values] : undefined);
                  return { rows: result.rows as Row[], rowCount: result.rowCount };
                },
              },
              runtimeConfig.configStore.configKey,
              runtimeConfig.configStore.pollIntervalMs,
            )
          : undefined;
      if (configSource) {
        await identityPool!.query("SELECT event_id FROM runtimeos_config_events LIMIT 0");
        await configSource.read();
      }
      return bootstrap(runtimeConfig, {
        instrumentationName: "@ai-gateway/vercel-adapter",
        defaultActor: "vercel-adapter",
        identityStore,
        configSource,
        durableBudgetLedger,
        agentRunStore,
      });
    })().catch(async (error: unknown) => {
      await identityPool?.end();
      identityPool = undefined;
      // A failed bootstrap must not be cached "successfully" as a
      // permanently-broken promise — the next invocation on this same
      // warm instance should get a fresh chance to bootstrap (e.g. after
      // an operator fixes a missing environment variable and redeploys),
      // rather than every subsequent request on this instance failing
      // forever with the same stale error.
      appPromise = undefined;
      cachedRouter = undefined;
      throw error;
    });
  }
  const app = await appPromise;
  cachedRouter ??= buildGatewayRouter(app);
  return { app, router: cachedRouter };
}
