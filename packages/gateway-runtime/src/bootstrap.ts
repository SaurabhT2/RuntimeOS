import { createClient } from "redis";
import { createTelemetry, type Telemetry } from "@ai-gateway/telemetry";
import {
  DEFAULT_GATEWAY_CONFIG,
  FileConfigSource,
  gatewayConfigSchema,
  loadConfig,
  type ConfigSource,
  type CredentialScope,
  type GatewayConfig,
} from "@ai-gateway/config";
import {
  DefaultModelRegistry,
  SEED_MODELS,
  type ModelDescriptor,
  type ModelRegistry,
  type ModelStore,
} from "@ai-gateway/model-registry";
import {
  AesGcmEncryptor,
  DefaultAuditLogger,
  DefaultCredentialResolver,
  DefaultResolutionChain,
  DbScopeResolver,
  DbSecretSource,
  EnvSecretSource,
  InMemoryCredentialStore,
  PlatformScopeResolver,
  generateEncryptionKey,
  type CredentialEncryptor,
  type CredentialResolver,
  type CredentialStore,
} from "@ai-gateway/credential-resolver";
import {
  DefaultHealthMonitor,
  RedisHealthMonitor,
  DefaultRetryEngine,
  InMemoryCircuitBreaker,
  RedisCircuitBreaker,
  type CircuitBreaker,
  type HealthMonitor,
} from "@ai-gateway/reliability";
import { DefaultPolicyEngine, type PolicyEngine } from "@ai-gateway/policy-engine";
import { DefaultStreamManager, type StreamManager } from "@ai-gateway/streaming";
import {
  DefaultExecutionOrchestrator,
  InMemoryProviderAdapterRegistry,
  type ExecutionOrchestrator,
  type ProviderAdapter,
} from "@ai-gateway/orchestrator";
import type { ExecuteRequest, ExecuteResponse } from "@ai-gateway/core-contracts";
import {
  AuthMiddleware,
  CacheMiddleware,
  MiddlewarePipeline,
  Rat¶»§q«^