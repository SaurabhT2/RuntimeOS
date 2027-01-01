import { vi } from "vitest";
import type { ModelDescriptor } from "@ai-gateway/model-registry";
import type { Telemetry } from "@ai-gateway/telemetry";
import type {
  CostEstimate,
  NormalizedChunk,
  NormalizedInvocation,
  NormalizedResult,
  ProviderAdapter,
  ProviderCapabilities,
  ProviderHealthSnapshot,
} from "@ai-gateway/orchestrator";
import type { ScopedCredential } from "@ai-gateway/credential-resolver";
import type { GatewayRuntimeConfig } from "../bootstrap.js";

/**
 * Test doubles shared by this package's own test suite and by both
 * hosting layers' test suites (`apps/gateway-server/test/`,
 * `apps/vercel-adapter/test/`) â€” the same rationale as sharing the
 * production code itself: a fake `ProviderAdapter` isn't hosting-specific,
 * so there is no reason for two apps to each maintain their own copy.
 *
 * `vitest` is a `devDependency` of this package (not a runtime
 * dependency) purely for `vi.fn()`; this module is only ever imported
 * from `test/` directories.
 */
export function fakeTelemetry(): Telemetry {
  return {
    startSpan: vi.fn(() => ({ setStatus: vi.fn(), end: vi.fn() }) as never),
    recordMetric: vi.fn(),
    log: vi.fn(),
  };
}

const CAPABILITIES: ProviderCapabilities = {
  supportsStreaming: true,
  supportsJsonMode: true,
  supportsToolCalling: true,
  supportsSystemMessages: true,
  maxContextTokens: 32_000,
  rateLimits: { requestsPerMinute: 60, tokensPerMinute: 60_000 },
};

export const TEST_MODEL_SEED: ModelDescriptor[] = [
¶»§q«^