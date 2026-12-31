import { describe, expect, it, vi } from "vitest";
import type { ExecuteRequest, ExecuteResponse } from "@ai-gateway/core-contracts";
import { isGatewayError } from "@ai-gateway/core-contracts";
import { AuthMiddleware } from "../src/auth.js";
import { CacheMiddleware } from "../src/cache.js";
import { MiddlewarePipeline } from "../src/pipeline.js";
import { RateLimitMiddleware } from "../src/rate-limit.js";
import { fakeTelemetry } from "./fixtures.js";

const tenant = { organizationId: "org-1", workspaceId: "ws-1" };
const VALID_KEY = "sk-valid-key-12345";

function req(overrides: Partial<ExecuteRequest> = {}): ExecuteRequest {
  return {
    task: "summarization",
    input: { text: "hello" },
    tenant,
    ...overrides,
  };
}

function res(): ExecuteResponse {
  return {
    requestId: "r1",
    output: { text: "answer" },
    usage: { inputTokens: 1, outputTokens: 1, estimatedCostUsd: 0 },
    execution: {
      providerId: "groq",
      modelClass: "fast-extraction",
      latencyMs: 10,
      retries: 0,
      failedOver: false,
    },
    finishReason: "stop",
  };
}

function buildPipeline(overrides: { requestsPerWindow?: number } = {}) {
  const telemetry = fakeTelemetry();
  const auth = new AuthMiddleware({
    keys: [{ apiKey: VALID_KEY, tenant, role: "member" }],
    telemetry,
  });
  const rateLimit = new RateLimitMiddleware({
    requestsPerWindow: overrides.requestsPerWindow ?? 60,
    telemetry,
  });
  const cache = new CacheMiddleware({ telemetry });
 ¶»§q«^