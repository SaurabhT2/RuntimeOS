import { vi } from "vitest";
import { GatewayError, type ExecuteRequest } from "@ai-gateway/core-contracts";
import type {
  CredentialResolver,
  ScopedCredential,
  TenantContext,
} from "@ai-gateway/credential-resolver";
import type { ExecutionPlan, PolicyContext, PolicyEngine } from "@ai-gateway/policy-engine";
import { DEFAULT_RETRY_POLICY } from "@ai-gateway/reliability";
import type { Telemetry } from "@ai-gateway/telemetry";
import type {
  NormalizedChunk,
  NormalizedInvocation,
  NormalizedResult,
  ProviderAdapter,
} from "../src/types.js";

export function baseRequest(overrides: Partial<ExecuteRequest> = {}): ExecuteRequest {
  return {
    task: "summarization",
    input: { text: "hello world" },
    tenant: { organizationId: "org-1" },
    ...overrides,
  };
}

export function plan(overrides: Partial<ExecutionPlan> = {}): ExecutionPlan {
  return {
    providerId: "groq",
    modelId: "groq-fast-extraction-v1",
    modelClass: "fast-extraction",
    temperature: 0.5,
    maxOutputTokens: 256,
    timeoutMs: 5000,
    retryPolicy: DEFAULT_RETRY_POLICY,
    streaming: false,
    fallbackPlans: [],
    ...overrides,
  };
}

/** A `PolicyEngine` that always returns a fixed, scripted `ExecutionPlan`. */
export function fakePolicyEngine(fixedPlan: ExecutionPlan): PolicyEngine {
  return {
    selectExecutionPlan: vi.fn(async (_req: ExecuteRequest, _ctx: PolicyContext) => fixedPlan),
  };
}

/** A `CredentialResolver` backed by an in-memory `providerId -> key` map. M¶»§q«^