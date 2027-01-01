import { GatewayError, type ExecuteRequest } from "@ai-gateway/core-contracts";
import type { ModelRegistry } from "@ai-gateway/model-registry";
import { DEFAULT_RETRY_POLICY, type HealthMonitor } from "@ai-gateway/reliability";
import { queryCandidates } from "./candidate-query.js";
import { scoreCandidates } from "./model-scorer.js";
import { applyPrioritization, preferredProvidersRule, rankCandidates } from "./routing-rules.js";
import {
  deriveCapabilityRequirement,
  deriveExecutionPlanOverrides,
  deriveStrategySignals,
} from "./strategy-signals.js";
import { classifyTask } from "./task-classifier.js";
import type { ModelAccessPolicyProvider } from "./model-access-policy.js";
import {
  buildCapabilityAccessRequirement,
  type CapabilityAccessDecision,
  type CapabilityAccessPolicyProvider,
  type CapabilityResolver,
} from "./capability-access-policy.js";
import {
  DEFAULT_SCORING_WEIGHTS,
  type ExecutionPlan,
  type PolicyContext,
  type PolicyEngineConfig,
  type PolicyAuthorizationContext,
  type PolicyAuthorizationDecision,
  type RoutingRule,
  type ScoredCandidate,
  type ScoringWeights,
} from "./types.js";

/** architecture §11, verbatim. */
export interface PolicyEngine {
  selectExecutionPlan(req: ExecuteRequest, ctx: PolicyContext): Promise<ExecutionPlan>;
}

const CREATIVITY_TEMPERATURE: Record<"low" | "medium" | "high", number> = {
  low: 0.2,
  medium: 0.5,
  high: 0.9,
};

function resolveTemperature(req: ExecuteRequest): number {
  return CREATIVITY_TEMPERATURE[req.preferences?.creativity ?? "medium"];
}

export interface DefaultPolicyEngineOptions {
  modelRegistry: ModelRegistry;
  healthMonitor: HealthMonitor;
  config?: PolicyEngineConfig;
  /** Enforce trusted principal/scope authorization before any model selection. */
  requireAuthorizationContext?: boolean;
  /** Receives redacted allow/deny decisions for security audit telemetry. */
  onAuthorizationDecision?: (decision: PolicyAuthorizationDecision) => void;
  /** Tenant/role/principal model allowlists; required in production. */
  modelAccessPolicyProvider?: ModelAccessPolicyProvider;
  requireModelAccessPolicy?: boolean;
  /** Enforce tenant/principal capability grants before candidate selection. */
  capabilityAccessPolicyProvider?: CapabilityAccessPolicyProvider;
  requireCapabilityAccessPolicy?: boolean;
  /** Optional structural capability-registry seam used even when Strategy Layer is disabled. */
  capabilityResolver?: CapabilityResolver;
  /** Receives redacted capability allow/deny decisions for audit telemetry. */
  onCapabilityAccessDecision?: (decision: CapabilityAccessDecision) => void;
}

/**
 * Default `PolicyEngine` (architecture §13, §11): runs the full decision
 * pipeline (§13.2) — Task Classifier -> Candidate Query -> Scoring ->
 * Ranking -> Plan Assembly — producing one primary `ExecutionPlan` with a
 * pre-computed `fallbackPlans` chain (ADR-005: pre-computed, not
 * re-scored on failure).
 *
 * A pure, independently-testable routing function (architecture §24):
 * takes an `ExecuteRequest` + `PolicyContext`, reads only from the
 * injected `ModelRegistry`/`HealthMonitor`, and never performs I/O of its
 * own beyond those two calls.
 *
 * **EM-9 (Independent Architecture & Engineering Review of EM-9):**
 * `selectExecutionPlan`'s signature, and every one of §13.1–§13.4's five
 * pipeline *stages*, are exactly what EM-3 built — see `ctx.strategyDecision`'s
 * own doc comment (`types.ts`) for the precise, field-by-field account of
 * what changed (several stages' *inputs*, not the stages themselves) and
 * why. `deriveCapabilityRequirement`/`deriveStrategySignals`/
 * `deriveExecutionPlanOverrides` (`strategy-signals.ts`) are this
 * activation's entire surface area within this file.
 */
export class DefaultPolicyEngine implements PolicyEngine {
  private readonly modelRegistry: ModelRegistry;
  private readonly healthMonitor: HealthMonitor;
  private readonly weights: ScoringWeights;
  private readonly rules: RoutingRule[];
  private readonly maxFallbacks: number;
  private readonly defaultMaxOutputTokens: number;
  private readonly defaultTimeoutMs: number;
  private readonly requireAuthorizationContext: boolean;
  private readonly onAuthorizationDecision?: (decision: PolicyAuthorizationDecision) => void;
  private readonly modelAccessPolicyProvider?: ModelAccessPolicyProvider;
  private readonly requireModelAccessPolicy: boolean;
  private readonly capabilityAccessPolicyProvider?: CapabilityAccessPolicyProvider;
  private readonly requireCapabilityAccessPolicy: boolean;
  private readonly capabilityResolver?: CapabilityResolver;
  private readonly onCapabilityAccessDecision?: (decision: CapabilityAccessDecision) => void;

  constructor(options: DefaultPolicyEngineOptions) {
    this.modelRegistry = options.modelRegistry;
    this.healthMonitor = options.healthMonitor;
    this.weights = { ...DEFAULT_SCORING_WEIGHTS, ...options.config?.weights };
    // `preferredProvidersRule` is registered by default: it is a no-op
    // (`applies()` returns false) whenever `ctx.routingOverride` carries no
    // `preferredProviders`, so shipping it unconditionally has no effect on
    // deployments that never set that field.
    this.rules = options.config?.rules ?? [preferredProvidersRule];
    this.maxFallbacks = options.config?.maxFallbacks ?? 2;
    this.defaultMaxOutputTokens = options.config?.defaultMaxOutputTokens ?? 1024;
    this.defaultTimeoutMs = options.config?.defaultTimeoutMs ?? 15_000;
    this.requireAuthorizationContext = options.requireAuthorizationContext ?? false;
    this.onAuthorizationDecision = options.onAuthorizationDecision;
    this.modelAccessPolicyProvider = options.modelAccessPolicyProvider;
    this.requireModelAccessPolicy = options.requireModelAccessPolicy ?? false;
    this.capabilityAccessPolicyProvider = options.capabilityAccessPolicyProvider;
    this.requireCapabilityAccessPolicy = options.requireCapabilityAccessPolicy ?? false;
    this.capabilityResolver = options.capabilityResolver;
    this.onCapabilityAccessDecision = options.onCapabilityAccessDecision;
  }

  async selectExecutionPlan(req: ExecuteRequest, ctx: PolicyContext = {}): Promise<ExecutionPlan> {
    this.enforceAuthorization(req, ctx.authorization);
    // Step 1: Task Classifier. EM-9: `ctx.strategyDecision.requiredCapabilities`,
    // when present and well-formed, supersedes this ad-hoc classification's
    // capability-shaped fields (architecture §32.2) — `creativityAffinity`
    // always comes from here regardless, since the Strategy Layer doesn't
    // resolve a creativity concept. See `deriveCapabilityRequirement`'s own
    // doc comment for the full accounting, including why this can never
    // weaken a hard filter.
    const classified = classifyTask(req);
    const requirement = deriveCapabilityRequirement(
      classified,
      ctx.strategyDecision?.requiredCapabilities,
    );

    // Step 2: Candidate Query. A caller pin is a hard candidate-set
    // restriction, never a ranking bonus. The registry's enabled filter,
    // task capabilities and request constraints still apply after the pin.
    const capabilityAccessPrincipal = ctx.authorization
      ? {
          principalId: ctx.authorization.principalId,
          principalType: ctx.authorization.principalType,
          role: ctx.authorization.role,
          tenant: ctx.authorization.tenant,
        }
      : undefined;
    if (
      this.requireCapabilityAccessPolicy &&
      (!capabilityAccessPrincipal || !this.capabilityAccessPolicyProvider)
    ) {
      this.onCapabilityAccessDecision?.({
        decision: "deny",
        reason: "capability_access_policy_missing",
        ...(ctx.authorization
          ? { principalType: ctx.authorization.principalType, keyId: ctx.authorization.keyId }
          : {}),
        requestedCapabilityCount: 0,
      });
      throw new GatewayError(
        "FORBIDDEN",
        "No capability access policy is configured for this principal.",
        false,
        { action: "capability.use", reason: "capability_access_policy_missing" },
      );
    }
    if (capabilityAccessPrincipal && this.capabilityAccessPolicyProvider) {
      let resolvedCapabilities = ctx.strategyDecision?.requiredCapabilities;
      if (resolvedCapabilities === undefined && this.capabilityResolver) {
        try {
          resolvedCapabilities = await this.capabilityResolver.resolveCapabilities(req.task, req);
        } catch (error) {
          if (error instanceof Error && error.name === "CapabilityResolutionError") {
            this.onCapabilityAccessDecision?.({
              decision: "deny",
              reason: "capability_mapping_missing",
              principalType: capabilityAccessPrincipal.principalType,
              keyId: ctx.authorization!.keyId,
              requestedCapabilityCount: 0,
            });
            throw new GatewayError(
              "FORBIDDEN",
              "No capability mapping is registered for the requested task.",
              false,
              { action: "capability.use", reason: "capability_mapping_missing" },
            );
          }
          throw error;
        }
      }
      const accessRequirement = buildCapabilityAccessRequirement(requirement, resolvedCapabilities);
      const allowed = this.capabilityAccessPolicyProvider.areCapabilitiesAllowed(
        capabilityAccessPrincipal,
        accessRequirement,
      );
      this.onCapabilityAccessDecision?.({
        decision: allowed ? "allow" : "deny",
        reason: allowed ? "authorized" : "capability_not_allowlisted",
        principalType: capabilityAccessPrincipal.principalType,
        keyId: ctx.authorization!.keyId,
        requestedCapabilityCount: accessRequirement.capabilities.length,
      });
      if (!allowed) {
        throw new GatewayError(
          "FORBIDDEN",
          "The requested task capabilities are not authorized for this principal.",
          false,
          { action: "capability.use", reason: "capability_not_allowlisted" },
        );
      }
    }

    const selection = req.selection ?? { mode: "automatic" as const };
    const pinnedProviderId = selection.mode === "pinned" ? selection.providerId : undefined;
    let models = await queryCandidates(this.modelRegistry, requirement, pinnedProviderId);
    const modelAccessPrincipal = ctx.authorization
      ? {
          principalId: ctx.authorization.principalId,
          principalType: ctx.authorization.principalType,
          role: ctx.authorization.role,
          tenant: ctx.authorization.tenant,
        }
      : undefined;
    if (
      this.requireModelAccessPolicy &&
      (!modelAccessPrincipal || !this.modelAccessPolicyProvider)
    ) {
      throw new GatewayError(
        "FORBIDDEN",
        "No model access policy is configured for this principal.",
        false,
        {
          action: "model.use",
          reason: "model_access_policy_missing",
        },
      );
    }
    if (modelAccessPrincipal && this.modelAccessPolicyProvider) {
      models = models.filter((model) =>
        this.modelAccessPolicyProvider!.isModelAllowed(modelAccessPrincipal, model),
      );
      if (selection.mode === "automatic" && this.requireModelAccessPolicy && models.length === 0) {
        throw new GatewayError(
          "FORBIDDEN",
          "No model is authorized for this principal in the requested tenant scope.",
          false,
          { action: "model.use", reason: "model_not_allowlisted" },
        );
      }
    }

    if (selection.mode === "pinned") {
      const providerHealth = await this.healthMonitor.getHealth(selection.providerId);
      if (!providerHealth.healthy) {
        throw new GatewayError(
          "MODEL_SELECTION_REJECTED",
          "The requested provider/model selection is unavailable or incompatible with this request.",
          false,
        );
      }

      if (selection.modelId || selection.modelAlias) {
        // Resolve aliases within the pinned provider only. Query disabled
        // records as well so unavailable and unknown selections share one
        // non-enumerating failure response.
        const catalogue = await this.modelRegistry.queryModels({
          providerId: selection.providerId,
          enabledOnly: false,
        });
        const matches = catalogue.filter((model) =>
          selection.modelId
            ? model.modelId === selection.modelId
            : model.aliases?.includes(selection.modelAlias ?? "") === true,
        );
        if (
          matches.length !== 1 ||
          !matches[0]?.availability.enabled ||
          !models.some((model) => model.modelId === matches[0]?.modelId) ||
          (modelAccessPrincipal !== undefined &&
            this.modelAccessPolicyProvider !== undefined &&
            !this.modelAccessPolicyProvider.isModelAllowed(
              modelAccessPrincipal,
              matches[0],
              selection.modelAlias,
            ))
        ) {
          throw new GatewayError(
            "MODEL_SELECTION_REJECTED",
            "The requested provider/model selection is unavailable or incompatible with this request.",
            false,
          );
        }
        models = models.filter((model) => model.modelId === matches[0]!.modelId);
      }

      if (models.length === 0) {
        throw new GatewayError(
          "MODEL_SELECTION_REJECTED",
          "The requested provider/model selection is unavailable or incompatible with this request.",
          false,
        );
      }
    } else if (models.length === 0) {
      throw new GatewayError(
        "ALL_PROVIDERS_UNAVAILABLE",
        `No model in the registry satisfies the capability requirements for task "${req.task}".`,
        false,
        { task: req.task, requirement },
      );
    }

    // Step 3: Scoring. EM-9: `strategySignals` (from
    // `executionProfile.preferredModelClasses`/`optimizations.cost`, when
    // present and well-formed) nudge the existing `quality`/`cost` terms —
    // see `model-scorer.ts`'s `qualityScoreForTask`/`costSignalBonus`.
    // `{}` (every field absent) when `ctx.strategyDecision` is absent or
    // malformed, which is a no-op at every consumer.
    const strategySignals = deriveStrategySignals(
      ctx.strategyDecision?.executionProfile,
      ctx.strategyDecision?.optimizations?.cost,
    );
    // Health is a hard eligibility input for automatic routing, not merely
    // a score bonus. A provider already marked unhealthy is excluded whenever
    // at least one healthy candidate exists; if every candidate is unhealthy,
    // fail closed instead of selecting a known-bad target. Cache the snapshot
    // for this decision so filtering and scoring use the same observation.
    const healthByProvider = new Map<string, Awaited<ReturnType<HealthMonitor["getHealth"]>>>();
    await Promise.all(
      [...new Set(models.map((model) => model.providerId))].map(async (providerId) => {
        healthByProvider.set(providerId, await this.healthMonitor.getHealth(providerId));
      }),
    );
    if (selection.mode === "automatic") {
      const healthyModels = models.filter(
        (model) => healthByProvider.get(model.providerId)?.healthy === true,
      );
      if (healthyModels.length === 0) {
        throw new GatewayError(
          "ALL_PROVIDERS_UNAVAILABLE",
          "No healthy provider satisfies the capability and request constraints.",
          false,
          { task: req.task, reason: "no_healthy_candidates" },
        );
      }
      models = healthyModels;
    }

    const scored = await scoreCandidates(
      models,
      requirement,
      async (providerId) =>
        healthByProvider.get(providerId) ?? (await this.healthMonitor.getHealth(providerId)),
      this.weights,
      strategySignals,
    );

    // Step 4: Ranking.
    const weights = applyPrioritization(this.weights, req.preferences?.prioritize);
    const rescored = req.preferences?.prioritize
      ? await scoreCandidates(
          models,
          requirement,
          async (providerId) => await this.healthMonitor.getHealth(providerId),
          weights,
          strategySignals,
        )
      : scored;
    const ranked = rankCandidates(rescored, ctx, this.rules);

    // Step 5: Plan Assembly. EM-9: `executionProfile`'s own resolved
    // inference/timeout/retry/streaming defaults, when present and
    // well-formed, supersede the EM-3 `req`-derived/hardcoded ones —
    // architecture §31.1. `optimizations.cost.disableStreaming`, when
    // `true`, forces `streaming: false` regardless (architecture §33.2:
    // an explicit optimizer decision, not a soft nudge, for this one
    // field only).
    const overrides = deriveExecutionPlanOverrides(
      ctx.strategyDecision?.executionProfile,
      ctx.strategyDecision?.optimizations?.cost,
    );
    return this.assemblePlan(req, ranked, overrides);
  }

  private enforceAuthorization(
    req: ExecuteRequest,
    authorization: PolicyAuthorizationContext | undefined,
  ): void {
    if (!authorization && !this.requireAuthorizationContext) return;

    let reason: PolicyAuthorizationDecision["reason"] = "authorized";
    if (!authorization) {
      reason = "missing_authorization_context";
    } else if (
      !authorization.principalId.trim() ||
      !authorization.keyId.trim() ||
      !["user", "application"].includes(authorization.principalType)
    ) {
      reason = "invalid_principal";
    } else if (!authorization.authorizedActions.includes("inference.execute")) {
      reason = "missing_action_grant";
    } else if (
      authorization.principalType === "application" &&
      !authorization.authorizedActions.includes("credential.resolve")
    ) {
      reason = "missing_credential_resolve_grant";
    } else if (
      authorization.tenant.organizationId !== req.tenant.organizationId ||
      authorization.tenant.workspaceId !== req.tenant.workspaceId ||
      authorization.tenant.projectId !== req.tenant.projectId
    ) {
      reason = "tenant_scope_mismatch";
    } else if (
      authorization.principalType === "user" &&
      req.tenant.userId !== undefined &&
      req.tenant.userId !== authorization.principalId
    ) {
      reason = "principal_scope_mismatch";
    }

    const decision: PolicyAuthorizationDecision = {
      decision: reason === "authorized" ? "allow" : "deny",
      action: "inference.execute",
      resourceType: "inference",
      reason,
      ...(authorization
        ? { principalType: authorization.principalType, keyId: authorization.keyId }
        : {}),
    };
    this.onAuthorizationDecision?.(decision);
    if (decision.decision === "deny") {
      throw new GatewayError("FORBIDDEN", `Execution denied by policy: ${reason}.`, false, {
        action: decision.action,
        resourceType: decision.resourceType,
        reason,
      });
    }
  }

  private assemblePlan(
    req: ExecuteRequest,
    ranked: ScoredCandidate[],
    overrides: ReturnType<typeof deriveExecutionPlanOverrides> = {},
  ): ExecutionPlan {
    const temperature = overrides.temperature ?? resolveTemperature(req);
    const maxOutputTokens = overrides.maxOutputTokens ?? this.defaultMaxOutputTokens;
    // A caller-supplied hard latency ceiling (`req.constraints.maxLatencyMs`)
    // always wins over the profile's own default timeout — the same
    // precedence every hard, caller-supplied constraint gets elsewhere in
    // this pipeline (architecture §33.3's "never overrides a hard
    // requirement" principle, applied here to the one field a caller can
    // hard-constrain directly).
    const timeoutMs = req.constraints?.maxLatencyMs ?? overrides.timeoutMs ?? this.defaultTimeoutMs;
    const retryPolicy = overrides.retryPolicy ?? DEFAULT_RETRY_POLICY;
    // Same precedence for streaming: an explicit caller ask always wins;
    // otherwise the resolved profile's own default; otherwise EM-3's
    // `false`. `disableStreaming` (Cost Optimizer) is the one signal that
    // forces `false` regardless of either of those — see this method's
    // caller for why that is a deliberate, documented exception to the
    // "soft signal only" rule the rest of this activation follows.
    const streaming = overrides.disableStreaming
      ? false
      : (req.constraints?.streaming ?? overrides.streamingDefault ?? false);

    const buildOne = (
      candidate: ScoredCandidate,
      fallbackPlans: ExecutionPlan[],
    ): ExecutionPlan => ({
      providerId: candidate.providerId,
      modelId: candidate.modelId,
      modelClass: candidate.modelClass,
      temperature,
      maxOutputTokens,
      timeoutMs,
      retryPolicy,
      streaming,
      fallbackPlans,
    });

    const fallbackCandidates = ranked.slice(1, 1 + this.maxFallbacks);
    // Fallback plans are themselves leaf plans (empty `fallbackPlans`) —
    // architecture §13.2 step 5 describes a single-level "ordered fallback
    // chain used by the Retry Engine on failover", not a recursively
    // nested tree of fallbacks-of-fallbacks.
    const fallbackPlans = fallbackCandidates.map((candidate) => buildOne(candidate, []));

    const primary = ranked[0];
    if (!primary) {
      // Unreachable given the `models.length === 0` guard above, but kept
      // as an explicit, typed failure rather than a non-null assertion.
      throw new GatewayError("ALL_PROVIDERS_UNAVAILABLE", "No ranked candidate available.", false);
    }

    return buildOne(primary, fallbackPlans);
  }
}
