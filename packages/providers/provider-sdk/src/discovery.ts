import type { ProviderAdapter } from "./provider-adapter.js";
import type { ProviderHealthSnapshot } from "./health.js";
import type { ScopedCredential } from "./credential.js";

/** Minimal health-monitor surface needed by provider discovery. */
export interface ProviderHealthReporter {
  reportSuccess(providerId: string, meta: { latencyMs: number }): void;
  reportFailure(providerId: string, reason: { code: string; message?: string }): void;
}

export interface ProviderDiscoveryResult {
  providerId: string;
  capabilities: ProviderAdapter["capabilities"];
  health: ProviderHealthSnapshot;
}

/**
 * Probe every registered adapter using its own health endpoint, then publish
 * the result into the shared health monitor used by automatic routing.
 * Credentials are resolved by the host so provider-sdk never depends on the
 * credential-resolver or on a concrete secret store.
 */
export async function discoverProviderHealth(
  adapters: readonly ProviderAdapter[],
  credentialForProvider: (providerId: string) => Promise<ScopedCredential>,
  healthReporter: ProviderHealthReporter,
  options: { now?: () => number } = {},
): Promise<ProviderDiscoveryResult[]> {
  const ids = new Set<string>();
  for (const adapter of adapters) {
    if (!adapter.id.trim() || ids.has(adapter.id)) {
      throw new TypeError("Provider discovery requires unique, non-empty adapter IDs.");
    }
    ids.add(adapter.id);
  }

  const now = options.now ?? Date.now;
  return Promise.all(
    adapters.map(async (adapter) => {
      const startedAt = now();
      let health: ProviderHealthSnapshot;
      try {
        const credential = await credentialForProvider(adapter.id);
        health = await adapter.healthCheck(credential);
        if (
          health.providerId !== adapter.id ||
          typeof health.healthy !== "boolean" ||
          !Number.isInteger(health.consecutiveFailures) ||
          health.consecutiveFailures < 0 ||
          Number.isNaN(Date.parse(health.lastCheckedAt))
        ) {
          throw new TypeError("Provider returned a malformed health snapshot.");
        }
      } catch {
        health = {
          providerId: adapter.id,
          healthy: false,
          lastCheckedAt: new Date(now()).toISOString(),
          consecutiveFailures: 1,
          message: "provider_health_discovery_failed",
        };
      }

      if (health.healthy) {
        healthReporter.reportSuccess(adapter.id, {
          latencyMs: health.latencyMs ?? Math.max(0, now() - startedAt),
        });
      } else {
        healthReporter.reportFailure(adapter.id, {
          code: "INTERNAL_ERROR",
          message: health.message ?? "Provider health check reported unhealthy.",
        });
      }

      return { providerId: adapter.id, capabilities: adapter.capabilities, health };
    }),
  );
}
