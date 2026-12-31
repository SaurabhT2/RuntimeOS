import { Pool } from "pg";
import { PostgresIdentityStore } from "@ai-gateway/middleware";
import {
  bootstrap,
  buildGatewayRouter,
  type GatewayApp,
  type Router,
} from "@ai-gateway/gateway-runtime";
import { loadVercelConfigFromEnv } from "./vercel-config.js";

/**
 * `apps/gateway-server/src/index.ts` calls `bootstrap()` exactly once, at
 * process start, before `.listen()` opens the socket â€” every request
 * afterward reuses that one `GatewayApp`. There is no process-start
 * moment here: Vercel invokes an exported request handler per request
 * inside a platform-managed execution environment, and (per EM-5.5's
 * approved architecture, Â§4/Â§9) *may* reuse that environment, its module
 * scope, and any objects held in it, across multiple invocations on the
 * same warm instance â€” or may not, on a cold start or a new instance.
 *
 * This lazily bootstraps on the *first* invocation a given instance
 * handles, then caches both the resulting `GatewayApp` and its
 * `buildGatewayRouter(app)` route table in module scope, so every later
 * invocation on that same warm instance reuses the identical `GatewayApp`
 * (same `orchestrator`, same in-memory rate-limit/cache/circuit-breaker
 * state, same adapters) *and* skips rebuilding the route table on every
 * request â€” the closest a platform-managed instance can get to
 * "`bootstrap()`/route registration run once per running process,"
 * without ever calling `.listen()` or owning the process itself. A cold
 * start o¶»§q«^