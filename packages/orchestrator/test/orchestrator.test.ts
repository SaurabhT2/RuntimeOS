import { beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayError, isGatewayError } from "@ai-gateway/core-contracts";
import {
  DefaultHealthMonitor,
  DefaultRetryEngine,
  InMemoryCircuitBreaker,
} from "@ai-gateway/reliability";
import { DefaultStreamManager } from "@ai-gateway/streaming";
import {
  DefaultExecutionOrchestrator,
  type ExecutionOrchestratorOptions,
} from "../src/orchestrator.js";
import { InMemoryProviderAdapterRegistry } from "../src/types.js";
import {
  baseRequest,
  fakeAdapter,
  fakeCredentialResolver,
  fakePolicyEngine,
  fakeTelemetry,
  failingAdapter,
  plan,
} from "./fixtures.js";

/** Fast, deterministic RetryEngine â€” no real sleeps. */
function retryEngine(): DefaultRetryEngine {
  return new DefaultRetryEngine({ sleep: async () => {} });
}

function buildOrchestrator(
  overrides: Partial<ExecutionOrchestratorOptions> = {},
): DefaultExecutionOrchestrator {
  return new DefaultExecutionOrchestrator({
    policyEngine: fakePolicyEngine(plan()),
    credentialResolver: fakeCredentialResolver({ groq: "gk", "nvidia-nim": "nk" }),
    retryEngine: retryEngine(),
    circuitBreaker: new InMemoryCircuitBreaker(),
    healthMonitor: new DefaultHealthMonitor(),
    streamManager: new DefaultStreamManager(),
    adapterRegistry: new InMemoryProviderAdapterRegistry([fakeAdapter("groq")]),
    telemetry: fakeTelemetry(),
    now: () => 0,
    generateRequestId: () => "gen-id",
    ...overrides,
  });
}

describe("DefaultExecut¶»§q«^