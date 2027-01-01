import { describe, expect, it, vi } from "vitest";
import { RedisHealthMonitor } from "../src/health-monitor.js";
import type { ProviderHealthSnapshot } from "../src/types.js";

function mockRedis(values: Map<string, string> = new Map(), keys: string[] = []) {
  return {
    eval: vi.fn(async () => "ok"),
    get: vi.fn(async (key: string) => values.get(key) ?? null),
    scanIterator: async function* () {
      for (const key of keys) yield key;
    },
  };
}

function snapshot(
  providerId: string,
  overrides: Partial<ProviderHealthSnapshot> = {},
): ProviderHealthSnapshot {
  return {
    providerId,
    healthy: true,
    latencyMs: 100,
    lastCheckedAt: "2027-01-01T00:00:00.000Z",
    consecutiveFailures: 0,
    ...overrides,
  };
}

describe("RedisHealthMonitor", () => {
  it("writes success and failure updates through the atomic Redis script", async () => {
    const redis = mockRedis();
    const monitor = new RedisHealthMonitor(redis as never, 3, "health:");
    await monitor.reportSuccess("ollama", { latencyMs: 42 });
    await monitor.reportFailure("groq", { code: "TIMEOUT", message: "upstream timeout" });

    expect(redis.eval).toHaveBeenCalledTimes(2);
    expect(redis.eval.mock.calls[0]?.[1]).toMatchObject({
      keys: ["health:ollama"],
      arguments: expect.arrayContaining(["success", "3", "ollama", "42"]),
    });
    expect(redis.eval.mock.calls[1]?.[1]).toMatchObject({
      keys: ["health:groq"],
      arguments: expect.arrayContaining(["failure", "3", "groq", "upstream timeout"]),
    });
  });

  it("returns the persisted health snapshot or a fresh healthy default", async () => {
    const values = new Map([["health:groq", JSON.stringify(snapshot("groq", { latencyMs: 17 }))]]);
    const redis = mockRedis(values);
    const monitor = new RedisHealthMonitor(redis as never, 3, "health:");

    await expect(monitor.getHealth("groq")).resolves.toMatchObject({
      providerId: "groq",
      healthy: true,
      latencyMs: 17,
    });
    await expect(monitor.getHealth("ollama")).resolves.toMatchObject({
      providerId: "ollama",
      healthy: true,
      consecutiveFailures: 0,
    });
  });

  it("chooses the lowest-latency healthy alternative and respects exclusions", async () => {
    const values = new Map([
      ["health:excluded", JSON.stringify(snapshot("excluded", { latencyMs: 1 }))],
      ["health:slow", JSON.stringify(snapshot("slow", { latencyMs: 90 }))],
      ["health:fast", JSON.stringify(snapshot("fast", { latencyMs: 12 }))],
      ["health:down", JSON.stringify(snapshot("down", { healthy: false, latencyMs: 2 }))],
    ]);
    const redis = mockRedis(values, [
      "health:excluded",
      "health:slow",
      "health:fast",
      "health:down",
      "health:missing",
    ]);
    const monitor = new RedisHealthMonitor(redis as never, 3, "health:");

    await expect(monitor.getHealthiestAlternative("summarization", ["excluded"])).resolves.toBe(
      "fast",
    );
  });

  it("returns null when no healthy non-excluded provider is present", async () => {
    const values = new Map([["health:down", JSON.stringify(snapshot("down", { healthy: false }))]]);
    const redis = mockRedis(values, ["health:down"]);
    const monitor = new RedisHealthMonitor(redis as never, 3, "health:");
    await expect(monitor.getHealthiestAlternative("summarization", [])).resolves.toBeNull();
  });
});
