import { createClient } from "redis";
import { createTelemetry, type Telemetry } from "@ai-gateway/telemetry";
import {
  DEFAULT_GATEWAY_CONFIG,
  FileConfigSource,
  gatewayConfigSchema,
  loadConfig,
  type ConfigSource,
  type CredentialFallbackPolicyConfig,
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
import {
  DefaultPolicyEngine,
  preferredProvidersRule,
  StaticModelAccessPolicyProvider,
  StaticCapabilityAccessPolicyProvider,
  type CapabilityAccessRule,
  type CapabilityAccessPolicyProvider,
  type ModelAccessRule,
  type PolicyEngine,
} from "@ai-gateway/policy-engine";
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
  RateLimitMiddleware,
  type ApiKeyRecord,
  type PostgresIdentityStore,
} from "@ai-gateway/middleware";
import { GroqAdapter } from "@ai-gateway/groq";
import { NimAdapter } from "@ai-gateway/nvidia-nim";
import { MistralAdapter } from "@ai-gateway/mistral";
import { OllamaAdapter } from "@ai-gateway/ollama";
import { DefaultCapabilityRegistry, SEED_CAPABILITIES } from "@ai-gateway/capability-registry";
import { createSeededExecutionProfileRegistry } from "@ai-gateway/execution-profile-registry";
import { createSeededRuntimeProfileRegistry } from "@ai-gateway/runtime-profiles";
import { DefaultCostOptimizer, InMemoryCacheClient } from "@ai-gateway/cost-optimizer";
import { DefaultPromptOptimizer } from "@ai-gateway/prompt-optimizer";
import { DefaultLearningRegistry } from "@ai-gateway/learning";
import { DefaultAIStrategyLayer, type AIStrategyLayer } from "@ai-gateway/strategy-layer";
import {
  DefaultBudgetEnforcer,
  InMemoryBudgetLedger,
  StaticBudgetPolicyProvider,
  type BudgetEnforcementMode,
  type BudgetEnforcer,
  type BudgetLedger,
  type DurableBudgetLedger,
  type BudgetPolicy,
  budgetProviderExclusionRule,
} from "@ai-gateway/budget-governance";
import { DefaultPipelineOrchestrator } from "@ai-gateway/pipeline-orchestrator";
import { AgentExecutionRuntime, AgentExecutionRuntimeError, StaticAgentTaskAuthorizer, type AgentTaskAccessRule, type AgentTaskAuthorizer, type AgentRunStore } from "@ai-gateway/agent-runtime";
import { BUILT_IN_AGENTS, InMemoryAgentRegistry } from "@ai-gateway/agent-registry";
import type { AgentTaskExecutor, AgentTaskResult } from "@ai-gateway/agent-runtime";
import { InMemoryToolRegistry, ToolInvocationRuntime, type ToolInvocationAuthorizer, type ToolAuditSink, type ToolAuditEvent } from "@ai-gateway/tool-runtime";
import { PluginHost, loadPlugins, type PluginLoadResult, type PluginPermission, type PluginSource } from "@ai-gateway/plugin-system";
import { PluginExecutionOrchestrator } from "./plugin-execution-orchestrator.js";
import { EmbeddingExecutor, type EmbeddingRoute } from "./embedding-executor.js";

/**
 * The RuntimeOS composition root — architecture §6.4's "the only place in
 * the entire codebase permitted to import a concrete implementation of
 * every interface simultaneously." This package is the **shared** home for
 * that composition root: every hosting-specific application (`apps/
 * gateway-server`, `apps/vercel-adapter`, and any future target) calls the
 * same `bootstrap()` here rather than each defining/maintaining its own
 * copy (see `docs/adr/0011-shared-gateway-runtime-package.md` for why this
 * package exists and what stays app-side instead).
 *
 * `GatewayRuntimeConfig` deliberately has **no host/port/listen-address
 * section**: `bootstrap()` never reads one (it never has — this isn't a
 * new restriction introduced by extracting this file, just making explicit
 * a fact that was already true). Host/port belong to
 * `apps/gateway-server`'s own config loader, which constructs its own,
 * app-local config shape that is a superset of `GatewayRuntimeConfig` and
 * passes it here unchanged; `apps/vercel-adapter`'s loader has no such
 * section at all, since Vercel owns request routing entirely. Hosting
 * lifecycle (listen sockets, signal handling, Vercel Function invocation)
 * is exactly the boundary this package does not cross — see this
 * package's README, "What belongs here vs. what stays in an app."
 */
export interface GatewayRuntimeConfig {
  /** Optional path to a `GatewayConfig` JSON file (`@ai-gateway/config`'s `FileConfigSource`). Falls back to `DEFAULT_GATEWAY_CONFIG` plus hot-reload disabled when omitted. */
  gatewayConfigPath?: string;
  /** Durable versioned configuration source; production must use PostgreSQL. */
  configStore?: {
    storage: "postgres" | "file" | "defaults";
    configKey: string;
    pollIntervalMs: number;
  };
  /** Which environment variable holds each provider's platform-managed API key (`PlatformScopeResolver`'s own constructor shape, architecture §16.1). */
  providerPlatformKeyEnvVars: {
    groq: string;
    "nvidia-nim": string;
  };
  /** Explicit tenant-scoped embedding routes; clients cannot select provider or model. */
  embeddingRoutes?: EmbeddingRoute[];
  enableOllamaEmbeddings?: boolean;
  ollamaBaseUrl?: string;
  credentialFallbackPolicy?: CredentialFallbackPolicyConfig;
  credentialPriority: CredentialScope[];
  apiKeys: ApiKeyRecord[];
  /** Tenant, role and principal model allowlists. Missing rules deny in production. */
  modelAccessPolicies?: ModelAccessRule[];
  requireModelAccessPolicy?: boolean;
  /** Tenant/role/principal capability grants and restrictions; missing rules deny in production. */
  capabilityAccessPolicies?: CapabilityAccessRule[];
  requireCapabilityAccessPolicy?: boolean;
  /** Durable service identity configuration. Bootstrap keys are local/test only. */
  identityStore?: {
    storage: "postgres" | "bootstrap";
    databaseUrl?: string;
    pepper?: string;
    poolMax?: number;
    audience: string;
  };
  rateLimit: {
    requestsPerWindow?: number;
    windowMs?: number;
  };
  cache: {
    ttlMs?: number;
    includeTenantInKey?: boolean;
  };
  /** Shared Redis URL. Required for multi-instance deployments; omitted only for single-process development. */
  redisUrl?: string;
  /**
   * Both deployment application config loaders read ENABLE_STRATEGY_LAYER
   * and pass it here; when present, it wins over GatewayConfig. Omit to let
   * GatewayConfig.enableStrategyLayer (default false) govern.
   */
  enableStrategyLayer?: boolean;
  /**
   * Per-tenant BudgetPolicy records for StaticBudgetPolicyProvider.
   * Omitted or empty means Budget Governance is not constructed. Budget
   * Enforcement runs inside the Strategy Pipeline; shadow-mode policies
   * are inert when Strategy Layer is disabled, while enforcing mode rejects
   * that configuration at startup.
   */
  budgetPolicies?: BudgetPolicy[];
  /**
   * (v1.2, EM-10, Blueprint §7's explicit EM-10 risk mitigation) Defaults
   * to `"shadow"` — a fresh deployment that configures `budgetPolicies`
   * still enforces nothing until this is explicitly set to `"enforcing"`.
   */
  budgetEnforcementMode?: BudgetEnforcementMode;
  /** (v1.2, EM-10, ADR-014) Platform-wide pipeline step cap. Defaults to `pipeline-orchestrator`'s own default (20) when omitted. */
  maxPipelineSteps?: number;
  /** Exact-scope grants for agent dispatch; omitted means default deny. */
  agentTaskAccessPolicies?: AgentTaskAccessRule[];
  /** Immutable version label for the active agent task access policy set. */
  agentTaskPolicyVersion?: string;
}

export interface GatewayApp {
  telemetry: Telemetry;
  gatewayConfig: GatewayConfig;
  modelRegistry: ModelRegistry;
  credentialResolver: CredentialResolver;
  healthMonitor: HealthMonitor;
  circuitBreaker: CircuitBreaker;
  policyEngine: PolicyEngine;
  streamManager: StreamManager;
  adapterRegistry: InMemoryProviderAdapterRegistry;
  orchestrator: ExecutionOrchestrator;
  embeddingExecutor: EmbeddingExecutor;
  auth: AuthMiddleware;
  rateLimit: RateLimitMiddleware;
  cache: CacheMiddleware;
  pipeline: MiddlewarePipeline;
  /** Closes the shared Redis connection owned by this bootstrap instance. */
  close: () => Promise<void>;
  adapters: ProviderAdapter[];
  /**
   * (v1.2, EM-8) Present only when the Strategy Layer feature flag
   * resolved to `true` (ADR-0017) — `undefined` when disabled, exactly
   * mirroring whether `orchestrator` itself was constructed with a
   * `strategyLayer` option. Exposed on `GatewayApp` for observability/
   * testing (e.g. asserting the flag actually took effect), not because
   * anything in this package calls it directly beyond the one
   * `DefaultExecutionOrchestrator` constructor call below.
   */
  strategyLayer?: AIStrategyLayer;
  /**
   * (v1.2, EM-10) Present only when `runtimeConfig.budgetPolicies` was
   * non-empty (and thus only ever alongside a defined `strategyLayer` —
   * see `budgetPolicies`'s own doc comment on `GatewayRuntimeConfig`).
   * Exposed the same way `strategyLayer` is: for observability/testing,
   * not because anything outside the one `DefaultAIStrategyLayer`
   * constructor call below needs it directly.
   */
  budgetEnforcer?: BudgetEnforcer;
  /**
   * (v1.2, EM-10 Review Finding 1) The *same* `BudgetLedger` instance
   * `budgetEnforcer` reads from and `orchestrator`'s `onExecutionCompleted`
   * hook writes to. Exposed for the same reason `budgetEnforcer` is —
   * observability/testing (e.g. asserting cumulative spend actually
   * accrued across requests) — not because anything outside the two
   * constructor call sites above needs it directly. `undefined` under the
   * exact same conditions `budgetEnforcer` is.
   */
  budgetLedger?: BudgetLedger;
  /**
   * (v1.2, EM-10) Wraps `orchestrator` — never a second execution engine,
   * always this exact instance's public `execute()`. Constructed
   * unconditionally (Multi-Step Pipelines, architecture §41, have no
   * feature flag of their own — a caller who never sends a pipeline
   * request is completely unaffected by this existing).
   */
  pipelineOrchestrator: DefaultPipelineOrchestrator;
  /** Bounded agent DAG runtime; capability authorization fails closed unless a Control Plane authorizer is injected. */
  agentRuntime: AgentExecutionRuntime;
  /** Durable run/checkpoint adapter when supplied by the hosting composition root. */
  agentRunStore?: AgentRunStore;
  /** Versioned tool registry and per-invocation authorization runtime. */
  toolRuntime: ToolInvocationRuntime;
  pluginHost: PluginHost;
  pluginLoadResult: PluginLoadResult;
}

/**
 * Test/embedding seam: lets a caller substitute fake provider adapters or
 * model-registry seed data without touching this file. Both apps' test
 * suites use this; a real deployment should rely on the defaults.
 *
 * `instrumentationName`/`defaultActor` are the one piece of per-caller
 * *identity* `bootstrap()` needs (they show up in telemetry spans and in
 * `DefaultCredentialResolver`'s audit log's `actor` field respectively) —
 * not environment-derived config, so they live here rather than on
 * `GatewayRuntimeConfig`. Their defaults are `apps/gateway-server`'s
 * original, pre-extraction v1.0.2 values (`"@ai-gateway/gateway-server"`/
 * `"gateway-server"`) so that app's call site (`bootstrap(serverConfig)`,
 * unchanged) continues to produce byte-for-byte identical telemetry/audit
 * output after this extraction. `apps/vercel-adapter` passes its own
 * (`"@ai-gateway/vercel-adapter"`/`"vercel-adapter"`) explicitly.
 */
export interface BootstrapOverrides {
  adapters?: ProviderAdapter[];
  /** Inject a durable model store from the hosting composition root. */
  modelStore?: ModelStore;
  /** Inject the authoritative configuration source from the hosting composition root. */
  configSource?: ConfigSource;
  modelRegistrySeed?: ModelDescriptor[];
  instrumentationName?: string;
  defaultActor?: string;
  /** Inject durable credential storage from the hosting composition root. */
  credentialStore?: CredentialStore;
  /** Inject durable principal/key authentication from the hosting composition root. */
  identityStore?: PostgresIdentityStore;
  /** Inject an asynchronous KMS-backed or synchronous local encryptor. */
  credentialEncryptor?: CredentialEncryptor;
  /** Production enforcement requires an explicitly supplied durable ledger. */
  durableBudgetLedger?: DurableBudgetLedger;
  /** Control Plane callback that revalidates principal, tenant, agent version and requested capabilities per task. */
  agentTaskAuthorizer?: AgentTaskAuthorizer;
  /** Inject durable run/checkpoint storage; omission uses no persistence and disables resume. */
  agentRunStore?: AgentRunStore;
  /** Enable interrupted-task replay only when the executor propagates the stable idempotency key downstream. */
  executorSupportsIdempotency?: boolean;
  /** Optional host adapter; defaults to the shared RuntimeOS ExecutionOrchestrator. */
  agentTaskExecutor?: AgentTaskExecutor;
  /** Explicitly registered, versioned external tools. */
  toolRegistry?: InMemoryToolRegistry;
  /** Fresh exact-scope authorization callback for every external tool invocation. */
  toolInvocationAuthorizer?: ToolInvocationAuthorizer;
  /** Durable production audit sink; omission uses a process-local sink only. */
  toolAuditSink?: ToolAuditSink;
  pluginSources?: PluginSource[];
  pluginPermissions?: Readonly<Record<string, PluginPermission[]>>;
}

async function loadGatewayConfig(
  path: string | undefined,
  injectedSource?: ConfigSource,
): Promise<GatewayConfig> {
  if (injectedSource) return loadConfig(injectedSource);
  if (!path) return DEFAULT_GATEWAY_CONFIG;
  return loadConfig(new FileConfigSource(path));
}

/**
 * Constructs every platform package instance and wires them into one
 * `GatewayApp` bundle. This exact construction — same packages, same
 * constructors, same order — is what every hosting-specific app in this
 * repository calls; none of them redefine it.
 *
 * `GatewayConfig.reliability` is parsed and validated
 * (`gatewayConfigSchema`) but not yet consumed by anything constructed
 * below (`DefaultHealthMonitor`/`InMemoryCircuitBreaker`/
 * `DefaultRetryEngine` all use their own internal defaults) — see
 * `docs/adr/0010-gatewayconfig-reliability-section-unconsumed.md`.
 */
export async function bootstrap(
  runtimeConfig: GatewayRuntimeConfig,
  overrides: BootstrapOverrides = {},
): Promise<GatewayApp> {
  const redis = runtimeConfig.redisUrl ? createClient({ url: runtimeConfig.redisUrl }) : undefined;
  if (redis) {
    redis.on("error", (error) => console.error("RuntimeOS Redis error", error));
    await redis.connect();
  }

  const otlpEndpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  const tracesEndpoint = process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT;
  const metricsEndpoint = process.env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT;
  const logsEndpoint = process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT;
  const hasSignalEndpoint = Boolean(tracesEndpoint || metricsEndpoint || logsEndpoint);
  const hasAllSignalEndpoints = Boolean(tracesEndpoint && metricsEndpoint && logsEndpoint);
  if (!otlpEndpoint && hasSignalEndpoint && !hasAllSignalEndpoints) {
    throw new Error(
      "Configure OTEL_EXPORTER_OTLP_ENDPOINT or all three per-signal OTLP endpoints.",
    );
  }
  const telemetry = createTelemetry({
    instrumentationName: overrides.instrumentationName ?? "@ai-gateway/gateway-server",
    ...(otlpEndpoint || hasAllSignalEndpoints
      ? {
          openTelemetry: {
            endpoint: otlpEndpoint ?? tracesEndpoint!,
            tracesEndpoint,
            metricsEndpoint,
            logsEndpoint,
            serviceName: process.env.OTEL_SERVICE_NAME ?? "runtimeos-gateway",
            serviceVersion: process.env.OTEL_SERVICE_VERSION ?? "1.2.0",
            environment: process.env.DEPLOYMENT_ENVIRONMENT ?? process.env.NODE_ENV ?? "unknown",
            sampleRatio: process.env.OTEL_TRACES_SAMPLER_ARG
              ? Number(process.env.OTEL_TRACES_SAMPLER_ARG)
              : 1,
            metricExportIntervalMs: process.env.OTEL_METRIC_EXPORT_INTERVAL
              ? Number(process.env.OTEL_METRIC_EXPORT_INTERVAL)
              : 30_000,
            headers: process.env.OTEL_EXPORTER_OTLP_HEADERS
              ? Object.fromEntries(
                  process.env.OTEL_EXPORTER_OTLP_HEADERS.split(",").map((entry) => {
                    const separator = entry.indexOf("=");
                    return separator < 1
                      ? [entry.trim(), ""]
                      : [
                          entry.slice(0, separator).trim(),
                          decodeURIComponent(entry.slice(separator + 1).trim()),
                        ];
                  }),
                )
              : undefined,
          },
        }
      : {}),
  });

  const gatewayConfig = await loadGatewayConfig(
    runtimeConfig.gatewayConfigPath,
    overrides.configSource,
  );
  const parsedGatewayConfig = gatewayConfigSchema.safeParse(gatewayConfig);
  if (!parsedGatewayConfig.success) {
    throw new Error(`GatewayConfig failed schema validation: ${parsedGatewayConfig.error.message}`);
  }

  const credentialPriority =
    runtimeConfig.credentialPriority.length > 0
      ? runtimeConfig.credentialPriority
      : parsedGatewayConfig.data.credentialPriority;

  // --- Model Registry ---------------------------------------------------
  const modelRegistry = new DefaultModelRegistry({
    store: overrides.modelStore,
    seed: overrides.modelRegistrySeed ?? SEED_MODELS,
  });

  // --- Credential Resolver ------------------------------------------------
  const credentialStore = overrides.credentialStore ?? new InMemoryCredentialStore();
  const encryptor = overrides.credentialEncryptor ?? new AesGcmEncryptor(generateEncryptionKey());
  const auditLogger = new DefaultAuditLogger(telemetry);

  const resolvers = [
    new PlatformScopeResolver({
      groq: runtimeConfig.providerPlatformKeyEnvVars.groq,
      "nvidia-nim": runtimeConfig.providerPlatformKeyEnvVars["nvidia-nim"],
    }),
    new DbScopeResolver("user", credentialStore),
    new DbScopeResolver("project", credentialStore),
    new DbScopeResolver("workspace", credentialStore),
    new DbScopeResolver("organization", credentialStore),
  ];
  const resolutionChain = new DefaultResolutionChain({
    resolvers,
    sources: [new EnvSecretSource(), new DbSecretSource(credentialStore, encryptor)],
    fallbackPolicy:
      runtimeConfig.credentialFallbackPolicy ?? parsedGatewayConfig.data.credentialFallbackPolicy,
    priority: credentialPriority,
  });
  const credentialResolver = new DefaultCredentialResolver({
    chain: resolutionChain,
    auditLogger,
    defaultActor: overrides.defaultActor ?? "gateway-server",
  });

  // --- Reliability ---------------------------------------------------------
  const healthMonitor: HealthMonitor = redis
    ? new RedisHealthMonitor(redis)
    : new DefaultHealthMonitor();
  const circuitBreaker: CircuitBreaker = redis
    ? new RedisCircuitBreaker(redis)
    : new InMemoryCircuitBreaker();
  const retryEngine = new DefaultRetryEngine();

  // --- Capability Registry ---------------------------------------------------
  // Shared with Strategy Layer and Policy Engine. Capability authorization
  // therefore remains active even when the optional Strategy Layer is off.
  const capabilityRegistry = new DefaultCapabilityRegistry({ seed: SEED_CAPABILITIES });

  // --- Policy Engine ---------------------------------------------------------
  const capabilityAccessPolicyProvider: CapabilityAccessPolicyProvider | undefined = runtimeConfig.capabilityAccessPolicies?.length
    ? new StaticCapabilityAccessPolicyProvider(runtimeConfig.capabilityAccessPolicies)
    : undefined;

  const policyEngine = new DefaultPolicyEngine({
    modelRegistry,
    healthMonitor,
    requireAuthorizationContext: true,
    config: { rules: [preferredProvidersRule, budgetProviderExclusionRule] },
    modelAccessPolicyProvider: runtimeConfig.modelAccessPolicies?.length
      ? new StaticModelAccessPolicyProvider(runtimeConfig.modelAccessPolicies)
      : undefined,
    requireModelAccessPolicy: runtimeConfig.requireModelAccessPolicy ?? false,
    capabilityAccessPolicyProvider,
    requireCapabilityAccessPolicy: runtimeConfig.requireCapabilityAccessPolicy ?? false,
    capabilityResolver: capabilityRegistry,
    onCapabilityAccessDecision: (decision) => {
      telemetry.log(
        decision.decision === "deny" ? "warn" : "info",
        "policy.capability_access.decision",
        {
          action: "capability.use",
          decision: decision.decision,
          reason: decision.reason,
          requestedCapabilityCount: decision.requestedCapabilityCount,
          ...(decision.principalType ? { principalType: decision.principalType } : {}),
          ...(decision.keyId ? { keyId: decision.keyId } : {}),
        },
      );
      telemetry.recordMetric("policy.capability_access." + decision.decision, 1, {
        reason: decision.reason,
      });
    },
    onAuthorizationDecision: (decision) => {
      telemetry.log(
        decision.decision === "deny" ? "warn" : "info",
        "policy.authorization.decision",
        {
          action: decision.action,
          resourceType: decision.resourceType,
          decision: decision.decision,
          reason: decision.reason,
          ...(decision.principalType ? { principalType: decision.principalType } : {}),
          ...(decision.keyId ? { keyId: decision.keyId } : {}),
        },
      );
      telemetry.recordMetric(`policy.authorization.${decision.decision}`, 1, {
        action: decision.action,
        reason: decision.reason,
      });
    },
  });

  // --- Budget Governance (v1.2, EM-10, architecture §43) --------------------
  // Constructed before `strategyLayer` below, since a non-empty
  // `budgetPolicies` list is what `strategyLayer`'s own construction reads
  // to decide whether to wire a `budgetEnforcer` into it at all.
  //
  // (EM-10 Review Finding 1) `budgetLedger` is hoisted to its own name,
  // rather than constructed inline as `DefaultBudgetEnforcer`'s `ledger`
  // option, specifically so this exact same instance can also be handed to
  // `orchestrator`'s `onExecutionCompleted` hook below —
  // `BudgetLedger.recordSpend` and `BudgetEnforcer.evaluate`'s
  // `BudgetLedger.getSpend` must read and write the *same* store, or spend
  // recorded post-execution would never be visible to a later evaluation.
  const enableStrategyLayer =
    runtimeConfig.enableStrategyLayer ?? parsedGatewayConfig.data.enableStrategyLayer ?? false;
  const hasBudgetPolicies = Boolean(runtimeConfig.budgetPolicies?.length);
  const enforcementRequested = (runtimeConfig.budgetEnforcementMode ?? "shadow") === "enforcing";

  if (enforcementRequested && !hasBudgetPolicies) {
    throw new Error("Budget enforcement requires at least one configured budget policy.");
  }

  if (enforcementRequested && !enableStrategyLayer) {
    throw new Error(
      "Budget enforcement requires ENABLE_STRATEGY_LAYER=true (or enableStrategyLayer in GatewayConfig).",
    );
  }

  if (enforcementRequested && !overrides.durableBudgetLedger) {
    throw new Error(
      "Budget enforcement requires an explicitly injected DurableBudgetLedger. " +
        "InMemoryBudgetLedger is not safe for enforcing mode because process restarts erase usage.",
    );
  }

  const budgetLedger: BudgetLedger | undefined =
    overrides.durableBudgetLedger ?? (hasBudgetPolicies ? new InMemoryBudgetLedger() : undefined);
  const budgetEnforcer: BudgetEnforcer | undefined =
    runtimeConfig.budgetPolicies && runtimeConfig.budgetPolicies.length > 0 && budgetLedger
      ? new DefaultBudgetEnforcer({
          ledger: budgetLedger,
          policyProvider: new StaticBudgetPolicyProvider(runtimeConfig.budgetPolicies),
          telemetry,
          // Blueprint §7 EM-10's own explicit risk mitigation: "shipping
          // with a 'shadow mode' ... for the first release, promoted to
          // enforcing mode only after a burn-in period" — a fresh
          // deployment enforces nothing until this is set explicitly.
          mode: runtimeConfig.budgetEnforcementMode ?? "shadow",
        })
      : undefined;

  // --- Strategy Layer (v1.2, EM-8, ADR-0017; EM-10 budgetEnforcer) ----------
  // "Disabled" and "no strategyLayer constructed" are the same state, by
  // design (see orchestrator's `ExecutionOrchestratorOptions.strategyLayer`
  // doc comment) — `enableStrategyLayer` is resolved once, here, and
  // nothing downstream needs its own copy of this flag.
  const strategyLayer: AIStrategyLayer | undefined = enableStrategyLayer
    ? new DefaultAIStrategyLayer({
        capabilityRegistry,
        executionProfileRegistry: createSeededExecutionProfileRegistry(),
        runtimeProfileRegistry: createSeededRuntimeProfileRegistry(),
        costOptimizer: new DefaultCostOptimizer(),
        promptOptimizer: new DefaultPromptOptimizer(),
        learningRegistry: new DefaultLearningRegistry(),
        cache: new InMemoryCacheClient(),
        budgetEnforcer,
      })
    : undefined;
  // `budgetPolicies` configured without `enableStrategyLayer` has no
  // effect (§43.3 places Budget Enforcement *inside* the Strategy
  // Pipeline) — not an error, per `budgetPolicies`'s own doc comment, but
  // exposed on `GatewayApp` only when it was actually wired in, so a
  // caller can't be misled into thinking it's active when it isn't.
  const wiredBudgetEnforcer = enableStrategyLayer ? budgetEnforcer : undefined;
  // Usage accounting is independent of the Strategy Layer feature flag:
  // a durable ledger must record successful executions even when policy
  // enforcement is disabled or running in shadow mode.
  const wiredBudgetLedger = budgetLedger;

  /**
   * (v1.2, EM-10 Review Finding 1) The production wiring `BudgetLedger.recordSpend`
   * was missing entirely: fired once per successful, non-cache-hit
   * `execute()` call — see `orchestrator`'s `onExecutionCompleted` doc
   * comment for the full contract (success-only, not cache hits, failure
   * of this hook never fails the request). `req.tenant` (the tenant the
   * request was actually executed for) and the real, post-execution
   * `response.execution.providerId`/`response.usage.estimatedCostUsd`
   * (not the pre-execution `plannedCostUsd` `BudgetEnforcementStage` saw)
   * are exactly the three arguments architecture §43.2's `recordSpend`
   * signature asks for. `undefined` when Budget Governance isn't actually
   * active — the same "absent means not there" contract every other
   * EM-10/EM-8 optional wiring in this file already follows.
   */
  const onExecutionCompleted = wiredBudgetLedger
    ? (req: ExecuteRequest, response: ExecuteResponse): Promise<void> =>
        wiredBudgetLedger.recordSpend(
          req.tenant,
          response.execution.providerId,
          response.usage.estimatedCostUsd,
          {
            requestId: req.requestId ?? response.requestId,
            applicationId:
              req.tenant.applicationId ??
              req.tenant.projectId ??
              (req.tenant.userId
                ? `user:${req.tenant.userId}`
                : `org:${req.tenant.organizationId}`),
            modelId: response.selection?.selectedModelId ?? response.execution.modelClass,
            correlationId: req.correlationId,
            inputTokens: response.usage.inputTokens,
            outputTokens: response.usage.outputTokens,
          },
        )
    : undefined;

  // --- Provider Adapters ---------------------------------------------------------
  const adapters: ProviderAdapter[] = overrides.adapters ?? [
    new GroqAdapter(),
    new NimAdapter(),
    new MistralAdapter(),
    ...(runtimeConfig.enableOllamaEmbeddings ? [new OllamaAdapter({ baseUrl: runtimeConfig.ollamaBaseUrl })] : []),
  ];
  const adapterRegistry = new InMemoryProviderAdapterRegistry(adapters);
  const embeddingExecutor = new EmbeddingExecutor(runtimeConfig.embeddingRoutes ?? [], credentialResolver, adapterRegistry, telemetry, capabilityAccessPolicyProvider, runtimeConfig.requireCapabilityAccessPolicy ?? false);

  // --- Governed Plugin System (R-39) -------------------------------------------
  const pluginHost = new PluginHost({
    permissionGrants: overrides.pluginPermissions ?? {},
    onPluginError: (event) => telemetry.log("error", "plugin hook failed", {
      eventType: "runtimeos.plugin.hook_failed", pluginName: event.pluginName, hook: event.hook,
      errorType: event.error instanceof Error ? event.error.name : "unknown",
    }),
  });
  const pluginLoadResult = await loadPlugins(pluginHost, overrides.pluginSources ?? []);
  for (const failure of pluginLoadResult.failures) telemetry.log("error", "plugin load failed", {
    eventType: "runtimeos.plugin.load_failed", pluginName: failure.pluginName ?? "unknown",
    errorType: failure.error instanceof Error ? failure.error.name : "unknown",
  });
  for (const adapter of adapters) pluginHost.notifyProviderRegistered(adapter);

  // --- Streaming ---------------------------------------------------------------
  const streamManager = new DefaultStreamManager();

  // --- Orchestrator ---------------------------------------------------------------
  const orchestrator = new DefaultExecutionOrchestrator({
    policyEngine,
    credentialResolver,
    retryEngine,
    streamManager,
    adapterRegistry,
    telemetry,
    circuitBreaker,
    healthMonitor,
    strategyLayer,
    onExecutionCompleted,
  });
  const governedOrchestrator = new PluginExecutionOrchestrator(orchestrator, pluginHost);

  // --- Middleware ---------------------------------------------------------------
  if (runtimeConfig.identityStore?.storage === "postgres" && !overrides.identityStore) {
    throw new Error(
      "PostgreSQL identity storage is configured, but the hosting composition root did not inject a durable identity store.",
    );
  }
  const auth = new AuthMiddleware({
    keys: runtimeConfig.apiKeys,
    telemetry,
    identityStore: overrides.identityStore,
    audience: runtimeConfig.identityStore?.audience,
  });
  const rateLimit = new RateLimitMiddleware({
    requestsPerWindow: runtimeConfig.rateLimit.requestsPerWindow,
    windowMs: runtimeConfig.rateLimit.windowMs,
    telemetry,
    redis,
  });
  const cache = new CacheMiddleware({
    ttlMs: runtimeConfig.cache.ttlMs,
    includeTenantInKey: runtimeConfig.cache.includeTenantInKey,
    telemetry,
    redis,
  });
  const pipeline = new MiddlewarePipeline({ auth, rateLimit, cache });

  // --- Pipeline Orchestrator (v1.2, EM-10, architecture §41) ----------------
  // Wraps `orchestrator` above — the exact same instance every single-request
  // caller uses, never a second execution engine.
  const pipelineOrchestrator = new DefaultPipelineOrchestrator({
    orchestrator: governedOrchestrator,
    maxSteps: runtimeConfig.maxPipelineSteps,
  });

  // --- Bounded Agent Execution (R-36) --------------------------------------
  // Agent manifests are platform-owned, immutable registry contracts. Task
  // capability names remain requests; a host-supplied Control Plane callback
  // must authorize each task before the execution adapter is invoked.
  const agentRegistry = new InMemoryAgentRegistry();
  for (const manifest of BUILT_IN_AGENTS) agentRegistry.register(manifest);
  const defaultAgentTaskExecutor: AgentTaskExecutor = async (envelope, signal, context) => {
    const dependencyResults = envelope.dependencyOutputs
      .map((reference) => context.resolveDependencyOutput(reference.outputRef))
      .filter((result): result is AgentTaskResult => result !== undefined)
      .map((result) => ({
        taskId: result.taskId,
        summary: result.summary,
        evidenceRefs: result.evidenceRefs,
        assumptions: result.assumptions,
        unknowns: result.unknowns,
      }));
    const request: ExecuteRequest = {
      contractVersion: "1.1",
      task: "complex_reasoning",
      constraints: {
        maxCostUsd: envelope.budget.maxCostUsd,
        maxLatencyMs: envelope.budget.timeoutMs,
      },
      input: {
        text: JSON.stringify({
          objective: envelope.objective,
          successCriteria: envelope.successCriteria,
          constraints: envelope.constraints,
          contextRefs: envelope.contextRefs,
          evidenceRefs: envelope.evidenceRefs,
          dependencyResults,
        }),
      },
      tenant: {
        organizationId: envelope.tenantId,
        workspaceId: envelope.workspaceId,
      },
      requestId: envelope.runId + ":" + envelope.taskId,
      correlationId: envelope.trace.correlationId,
    };
    const response = await governedOrchestrator.execute(request, context.authorization, signal);
    const summary =
      response.output.text ??
      (response.output.json === undefined ? "" : (JSON.stringify(response.output.json) ?? ""));
    return {
      taskId: envelope.taskId,
      agentId: envelope.agentId,
      agentVersion: envelope.agentVersion,
      state: response.finishReason === "cancelled" ? "cancelled" : "succeeded",
      summary,
      outputRef: "runtimeos:" + envelope.runId + ":" + envelope.taskId,
      evidenceRefs: [...envelope.evidenceRefs],
      assumptions: [],
      unknowns: [],
      proposedActions: [],
      estimatedCostUsd: response.usage.estimatedCostUsd,
      inputTokens: response.usage.inputTokens,
      outputTokens: response.usage.outputTokens,
      latencyMs: response.execution.latencyMs,
      warnings: [],
    };
  };
  const configuredAgentAuthorizer = runtimeConfig.agentTaskAccessPolicies?.length
    ? new StaticAgentTaskAuthorizer({
        policyVersion: runtimeConfig.agentTaskPolicyVersion ?? "",
        rules: runtimeConfig.agentTaskAccessPolicies,
      })
    : undefined;
  const agentTaskAuthorizer: AgentTaskAuthorizer =
    overrides.agentTaskAuthorizer ??
    (configuredAgentAuthorizer
      ? configuredAgentAuthorizer.authorize.bind(configuredAgentAuthorizer)
      : async () => {
          throw new AgentExecutionRuntimeError(
            "CONTROL_PLANE_AUTHORIZER_UNAVAILABLE",
            "Agent task dispatch requires a configured Control Plane authorizer.",
          );
        });
  const toolRegistry = overrides.toolRegistry ?? new InMemoryToolRegistry();
  const toolAuditEvents: ToolAuditEvent[] = [];
  const toolAuditSink = overrides.toolAuditSink ?? {
    append: async (event: ToolAuditEvent) => { toolAuditEvents.push(event); },
  };
  const toolInvocationAuthorizer: ToolInvocationAuthorizer = overrides.toolInvocationAuthorizer ??
    (async () => ({ allowed: false, policyVersion: "default-deny", reasonCode: "CONTROL_PLANE_AUTHORIZER_UNAVAILABLE" }));
  const toolRuntime = new ToolInvocationRuntime({
    registry: toolRegistry,
    authorize: toolInvocationAuthorizer,
    audit: toolAuditSink,
  });
  const agentRuntime = new AgentExecutionRuntime({
    registry: agentRegistry,
    authorize: agentTaskAuthorizer,
    execute: overrides.agentTaskExecutor ?? defaultAgentTaskExecutor,
    toolRuntime,
    runStore: overrides.agentRunStore,
    executorSupportsIdempotency: overrides.executorSupportsIdempotency,
  });

  return {
    telemetry,
    gatewayConfig: parsedGatewayConfig.data,
    modelRegistry,
    credentialResolver,
    healthMonitor,
    circuitBreaker,
    policyEngine,
    streamManager,
    adapterRegistry,
    orchestrator: governedOrchestrator,
    embeddingExecutor,
    auth,
    rateLimit,
    cache,
    pipeline,
    close: async () => {
      if (redis?.isOpen) await redis.quit();
    },
    adapters,
    strategyLayer,
    budgetEnforcer: wiredBudgetEnforcer,
    budgetLedger: wiredBudgetLedger,
    pipelineOrchestrator,
    agentRuntime,
    ...(overrides.agentRunStore ? { agentRunStore: overrides.agentRunStore } : {}),
    toolRuntime,
    pluginHost,
    pluginLoadResult,
  };
}
