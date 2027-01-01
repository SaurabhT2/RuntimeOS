import { describe, expect, it, vi } from "vitest";
import type { ProviderAdapter } from "../src/provider-adapter.js";
import type { ScopedCredential } from "../src/credential.js";
import { discoverProviderHealth } from "../src/discovery.js";

const credential: ScopedCredential = {
  key: "test-key",
  scope: { providerId: "provider-a", tenantId: "tenant-a" },
};

function adapter(id: string, healthCheck: ProviderAdapter["healthCheck"]): ProviderAdapter {
  return {
    id,
    capabilities: {
      supportsStreaming: true,
      supportsJsonMode: true,
      supportsToolCalling: true,
      supportsSystemMessages: true,
      maxContextTokens: 4096,
      rateLimits: {},
    },
    invoke: vi.fn(),
    invokeStream: vi.fn(),
    healthCheck,
    estimateCost: () => ({
      estimatedInputTokens: 1,
      estimatedOutputTokens: 1,
      estimatedCostUsd: 0,
    }),
  };
}

describe("discoverProviderHealth", () => {
  it("probes every adapter and updates the shared health reporter", async () => {
    const reportSuccess = vi.fn();
    const reportFailure = vi.fn();
    const healthy = adapter("provider-a", async () => ({
      providerId: "provider-a",
      healthy: true,
      latencyMs: 12,
      lastCheckedAt: "2027-01-01T00:00:00.000Z",
      consecutiveFailures: 0,
    }));
    const unhealthy = adapter("provider-b", async () => ({
      providerId: "provider-b",
      healthy: false,
      message: "provider unavailable",
      lastCheckedAt: "2027-01-01T00:00:00.000Z",
      consecutiveFailures: 1,
    }));

    const results = await discoverProviderHealth([healthy, unhealthy], async () => credential, {
      reportSuccess,
      reportFailure,
    });

    expect(results.map((result) => result.providerId)).toEqual(["provider-a", "provider-b"]);
    expect(results[0]?.health.healthy).toBe(true);
    expect(reportSuccess).toHaveBeenCalledWith("provider-a", { latencyMs: 12 });
    expect(reportFailure).toHaveBeenCalledWith("provider-b", {
      code: "INTERNAL_ERROR",
      message: "provider unavailable",
    });
  });

  it("fails closed and records a failure when credential resolution or probing throws", async () => {
    const reportFailure = vi.fn();
    const results = await discoverProviderHealth(
      [adapter("provider-a", vi.fn())],
      async () => {
        throw new Error("credential unavailable");
      },
      { reportSuccess: vi.fn(), reportFailure },
    );
    expect(results[0]?.health.healthy).toBe(false);
    expect(results[0]?.health.message).toBe("provider_health_discovery_failed");
    expect(reportFailure).toHaveBeenCalledOnce();
  });

  it("rejects duplicate provider IDs rather than silently overwriting discovery results", async () => {
    const probe = adapter("provider-a", vi.fn());
    await expect(
      discoverProviderHealth([probe, probe], async () => credential, {
        reportSuccess: vi.fn(),
        reportFailure: vi.fn(),
      }),
    ).rejects.toThrow("unique, non-empty");
  });
});
