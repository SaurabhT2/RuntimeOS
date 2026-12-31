import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RedisClientType } from "redis";
// Redis module generics are invariant; the runtime accepts clients with optional Redis modules.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RedisClient = RedisClientType<any, any, any>;
import { createClient } from "redis";
import { RateLimitMiddleware } from "../src/rate-limit.js";
import { CacheMiddleware } from "../src/cache.js";
import { fakeTelemetry } from "./fixtures.js";

const redisUrl = process.env.REDIS_URL;
describe.skipIf(!redisUrl)("Redis shared middleware state", () => {
  let a: RedisClient;
  let b: RedisClient;
  const prefix = `runtimeos:test:${Date.now()}:`;
  beforeAll(async () => {
    a = createClient({ url: redisUrl! });
    b = createClient({ url: redisUrl! });
    a.on("error", () => undefined);
    b.on("error", () => undefined);
    await Promise.all([a.connect(), b.connect()]);
  });
  afterAll(async () => {
    if (a?.isOpen) await a.quit();
    if (b?.isOpen) await b.quit();
  });

  it("atomically shares tenant quotas across independent clients and isolates tenants", async () => {
    const first = new RateLimitMiddleware({
      requestsPerWindow: 2,
      windowMs: 60_000,
      telemetry: fakeTelemetry(),
      redis: a,
      keyPrefix: `${prefix}rl:`,
    });
    const second = new RateLimitMiddleware({
      requestsPerWindow: 2,
      windowMs: 60_000,
      telemetry: fakeTelemetry(),
      redis: b,
      keyPrefix: `${prefix}rl:`,
    });
    const tenant = { organizationId: "org-a", workspaceId: "ws-a" };
    const results = await Promise.all([
      first.check(tenant),
      second.check(tenant),
      first.check(tenant),
    ]);
    expect(results.filter((x) => x.allowed)).toHaveLength(2);
    expect((await second.check(tenant)).allowed).toBe(false);
    expect((await second.check({ organizationId: "org-b", workspaceId: "ws-b" })).allowed).toBe(
      true,
    );
  });

  it("shares cached responses and invalidation across independent clients", async () => {
    const first = new CacheMiddleware({
      telemetry: fakeTelemetry(),
      redis: a,
      keyPrefix: `${prefix}cache:`,
    });
    const second = new CacheMiddleware({
      telemetry: fakeTelemetry(),
      redis: b,
      keyPrefix: `${prefix}cache:`,
    });
    const request = {
      task: "summarization" as const,
      input: { text: "redis shared cache" },
      tenant: { organizationId: "org-a", workspaceId: "ws-a" },
    };
    const response = {
      requestId: "r-redis",
      output: { text: "shared" },
      usage: { inputTokens: 1, outputTokens: 1, estimatedCostUsd: 0 },
      execution: {
        providerId: "groq",
        modelClass: "fast-extraction",
        latencyMs: 1,
        retries: 0,
        failedOver: false,
      },
      finishReason: "stop" as const,
    };
    await first.set(request, response);
    expect(await second.get(request)).toEqual(response);
    await second.clear();
    expect(await first.get(request)).toBeUndefined();
  });
});
