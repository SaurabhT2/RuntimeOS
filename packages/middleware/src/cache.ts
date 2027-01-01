import { createHash } from "node:crypto";
import type { ExecuteRequest, ExecuteResponse } from "@ai-gateway/core-contracts";
import type { Telemetry } from "@ai-gateway/telemetry";
import type { AuthContext } from "./types.js";
import type { RedisClientType } from "redis";
// Redis module generics are invariant; the runtime accepts clients with optional Redis modules.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RedisClient = RedisClientType<any, any, any>;

interface Entry {
  response: ExecuteResponse;
  expiresAt: number;
}

export interface CacheMiddlewareOptions {
  /** Time-to-live for a cached entry, in milliseconds. Default: 60_000. */
  ttlMs?: number;
  telemetry: Telemetry;
  /** Injected for deterministic tests. Defaults to `Date.now`. */
  now?: () => number;
  /**
   * architecture §20.4: "the response cache key includes tenant scope by
   * default (configurable to relax for genuinely tenant-independent,
   * non-sensitive tasks only)". `false` opts a `CacheMiddleware` instance
   * out of tenant-scoping entirely — a whole-instance setting, not a
   * per-request one, so relaxing it is a deliberate deployment-level
   * choice (e.g. a dedicated cache instance for a known-public task) and
   * never something a single caller can trigger for themselves. Default:
   * `true`.
   */
  includeTenantInKey?: boolean;
  /** Shared Redis connection for cross-instance response caching. */
  redis?: RedisClient;
  keyPrefix?: string;
}

const DEFAULT_TTL_MS = 60_000;

/**
 * A response cache keyed by tenant scope + request content (architecture
 * §20.4, §17's `D{Cached response available?}` node — a hit short-circuits
 * the entire Policy Engine → Provider Execution chain, per §17's `D --
 * yes --> Z2[Return cached response]`, §22's "removes a DB round-trip from
 * the hot path" framing applied to the whole request rather than just the
 * registry).
 *
 * Deliberately never caches a streaming request
 * (`ExecuteRequest.constraints.streaming`) — a cached `ExecuteResponse` has
 * no `StreamChunk` representation to replay — see `get`/`set`.
 *
 * In-memory only, same rationale and same Deferred Work note as
 * `RateLimitMiddleware` — see that class's doc comment.
 */
export class CacheMiddleware {
  private readonly ttlMs: number;
  private readonly telemetry: Telemetry;
  private readonly now: () => number;
  private readonly includeTenantInKey: boolean;
  private readonly redis?: RedisClient;
  private readonly keyPrefix: string;
  private readonly entries = new Map<string, Entry>();

  constructor(options: CacheMiddlewareOptions) {
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.telemetry = options.telemetry;
    this.now = options.now ?? Date.now;
    this.includeTenantInKey = options.includeTenantInKey ?? true;
    this.redis = options.redis;
    this.keyPrefix = options.keyPrefix ?? "runtimeos:response-cache:";
  }

  /** Returns a cached response for `req`, or `undefined` on a miss (including an expired entry, which is evicted). Always a miss for a streaming request — see class doc comment. */
  async get(req: ExecuteRequest, auth?: AuthContext): Promise<ExecuteResponse | undefined> {
    if (req.constraints?.streaming) {
      return undefined;
    }
    const key = this.keyFor(req, auth);
    if (this.redis) {
      try {
        const value = await this.redis.get(this.keyPrefix + key);
        if (!value) {
          this.telemetry.recordMetric("middleware.cache.miss", 1, { task: req.task });
          return undefined;
        }
        this.telemetry.recordMetric("middleware.cache.hit", 1, { task: req.task });
        return JSON.parse(value) as ExecuteResponse;
      } catch {
        // Cache is an optimization: Redis outages must not make inference unavailable.
        this.telemetry.recordMetric("middleware.cache.redis_error", 1, { operation: "get" });
        return undefined;
      }
    }
    const entry = this.entries.get(key);
    if (!entry) {
      this.telemetry.recordMetric("middleware.cache.miss", 1, { task: req.task });
      return undefined;
    }
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      this.telemetry.recordMetric("middleware.cache.miss", 1, {
        task: req.task,
        reason: "expired",
      });
      return undefined;
    }
    this.telemetry.recordMetric("middleware.cache.hit", 1, { task: req.task });
    return entry.response;
  }

  /** Stores `response` for `req`. A no-op for a streaming request — see class doc comment. */
  async set(req: ExecuteRequest, response: ExecuteResponse, auth?: AuthContext): Promise<void> {
    if (req.constraints?.streaming) {
      return;
    }
    const key = this.keyFor(req, auth);
    if (this.redis) {
      try {
        await this.redis.set(this.keyPrefix + key, JSON.stringify(response), { PX: this.ttlMs });
      } catch {
        this.telemetry.recordMetric("middleware.cache.redis_error", 1, { operation: "set" });
      }
      return;
    }
    this.entries.set(key, { response, expiresAt: this.now() + this.ttlMs });
  }

  /** Evicts every entry. Exposed for tests and for an admin-triggered cache flush (a plausible future `apps/gateway-server` operation — not itself EM-4 scope). */
  async clear(): Promise<void> {
    this.entries.clear();
    if (this.redis) {
      for await (const key of this.redis.scanIterator({ MATCH: this.keyPrefix + "*", COUNT: 100 }))
        await this.redis.del(key);
    }
  }

  /**
   * The cache key: tenant scope (unless {@link CacheMiddlewareOptions.includeTenantInKey}
   * is `false`) + `task` + a stable hash of `input` and `constraints`.
   * Deliberately excludes `requestId`/`correlationId` (caller-supplied
   * correlation data, not part of what makes two requests "the same
   * request" for caching purposes) and `preferences` (soft hints per
   * architecture §10.3 — two requests differing only in `preferences`
   * should still be able to share a cache entry, since preferences do not
   * change what a correct answer looks like, only how it is selected).
   */
  private keyFor(req: ExecuteRequest, auth?: AuthContext): string {
    const material = {
      task: req.task,
      input: req.input,
      constraints: req.constraints,
    };
    const hash = createHash("sha256").update(JSON.stringify(material)).digest("hex");
    // Tenant coordinates alone do not distinguish two application principals
    // operating in the same project. Keep principal identity in every cache
    // key, even when a deployment explicitly relaxes tenant scoping.
    const principalKey =
      auth?.principalId && auth.principalType
        ? JSON.stringify([auth.principalType, auth.principalId])
        : auth?.keyId
          ? JSON.stringify(["key", auth.keyId])
          : "anonymous";
    const tenant = this.includeTenantInKey ? tenantKey(req.tenant) : "tenant-independent";
    return `${tenant}:${principalKey}:${req.task}:${hash}`;
  }
}

function tenantKey(tenant: ExecuteRequest["tenant"]): string {
  // Structured encoding prevents delimiter collisions between independently
  // supplied tenant IDs (for example, "org:a"/"ws:b" vs "org"/"a:ws:b").
  return JSON.stringify([
    tenant.organizationId,
    tenant.workspaceId ?? null,
    tenant.projectId ?? null,
    tenant.userId ?? null,
  ]);
}
