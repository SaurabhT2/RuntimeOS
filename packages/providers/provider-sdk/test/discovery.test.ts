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
¶»§q«^