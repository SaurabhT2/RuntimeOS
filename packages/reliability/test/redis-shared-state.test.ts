import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RedisClientType } from "redis";
// Redis module generics are invariant; the runtime accepts clients with optional Redis modules.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RedisClient = RedisClientType<any, any, any>;
import { createClient } from "redis";
import { RedisCircuitBreaker, RedisHealthMonitor } from "../src/index.js";

const redisUrl = process.env.REDIS_URL;
describe.skipIf(!redisUrl)("Redis shared reliability state", () => {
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

  it("shares atomic circuit transitions and admits exactly one half-open probe", async () => {
    const first = new RedisCircuitBreaker(
      a,
      { rollingWindowSize: 4, minimumRequests: 2, failureRateThreshold: 0.5, cooldownMs: 80 },
      `${prefix}cb:`,
    );
    const second = new RedisCircuitBreaker(
      b,
      { rollingWindowSize: 4, minimumRequests: 2, failureRateThreshold: 0.5, cooldownMs: 80 },
      `${prefix}cb:`,
    );
    await first.recordFailure("tenant/provider/model");
    await first.recordFailure("tenant/provider/model");
    expect(await second.getState("tenant/provider/model")).toBe("open");
    expect(await second.canProceed("tenant/provider/model")).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const results = await Promise.all([
      first.canProceed("tenant/provider/model"),
      second.canProceed("tenant/provider/model"),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    await first.recordSuccess("tenant/provider/model");
    expect(await second.getState("tenant/provider/model")).toBe("closed");
  });

  it("shares provider health, atomic failure counts, and recovery", async () => {
    const first = new RedisHealthMonitor(a, 3, `${prefix}health:`);
    const second = new RedisHealthMonitor(b, 3, `${prefix}health:`);
    await Promise.all([
      first.reportFailure("provider-a", { code: "TIMEOUT" }),
      second.reportFailure("provider-a", { code: "TIMEOUT" }),
    ]);
    await first.reportFailure("provider-a", { code: "TIMEOUT" });
    expect((await second.getHealth("provider-a")).healthy).toBe(false);
    await second.reportSuccess("provider-a", { latencyMs: 42 });
    const recovered = await first.getHealth("provider-a");
    expect(recovered.healthy).toBe(true);
    expect(recovered.consecutiveFailures).toBe(0);
    expect(recovered.latencyMs).toBe(42);
  });
});

describe("Redis reliability outage semantics", () => {
  it("fails closed when Redis is unavailable for circuit-breaker state", async () => {
    const redis = {
      eval: async () => {
        throw new Error("redis unavailable");
      },
    } as never;
    const breaker = new RedisCircuitBreaker(redis);
    await expect(breaker.canProceed("provider::class")).rejects.toThrow("redis unavailable");
  });

  it("fails closed when Redis is unavailable for provider-health state", async () => {
    const redis = {
      eval: async () => {
        throw new Error("redis unavailable");
      },
      get: async () => {
        throw new Error("redis unavailable");
      },
    } as never;
    const monitor = new RedisHealthMonitor(redis);
    await expect(monitor.getHealth("provider")).rejects.toThrow("redis unavailable");
    await expect(monitor.reportFailure("provider", { code: "TIMEOUT" })).rejects.toThrow(
      "redis unavailable",
    );
  });
});
