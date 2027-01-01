import {
  type ExecuteRequest,
  type ExecuteResponse,
  executeRequestSchema,
  GatewayError,
  type GatewayErrorCode,
  isGatewayError,
  type StreamChunk,
} from "@ai-gateway/core-contracts";
import type { CredentialResolver } from "@ai-gateway/credential-resolver";
import type {
  PolicyAuthorizationContext,
  ExecutionPlan,
  PolicyContext,
  PolicyEngine,
} from "@ai-gateway/policy-engine";
import {
  type CircuitBreaker,
  type HealthMonitor,
  providerModelClassKey,
  type RetryEngine,
} from "@ai-gateway/reliability";
import type { AIStrategyLayer, StrategyDecision } from "@ai-gateway/strategy-layer";
import { toStreamChunk, type StreamManager } from "@ai-gateway/streaming";
import type { Telemetry } from "@ai-gateway/telemetry";
import { randomUUID } from "node:crypto";
import { SpanStatusCode } from "@opentelemetry/api";
import { buildCacheHitResponse, buildCacheHitStreamChunk } from "./cache-hit-response.js";
import { allProvidersUnavailable, isFailoverEligible } from "./errors.js";
import { buildNormalizedInvocation } from "./invocation-builder.js";
import { buildExecuteResponse, type ExecutionMeta } from "./response-mapper.js";
import type { NormalizedInvocation, ProviderAdapter, ProviderAdapterRegistry } from "./types.js";

/**
 * architecture Â§11's orchestrator interface, extended with `executeStream`
 * (architecture Â§12.1's streaming variant, Â§17's request lifecycle) and
 * `cancel` (a thin passthrough to `StreamManager.cancel`, exposed here so a
 * call¶»§q«^