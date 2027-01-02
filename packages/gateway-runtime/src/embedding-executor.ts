import { GatewayError } from "@ai-gateway/core-contracts";
import type { CredentialResolver } from "@ai-gateway/credential-resolver";
import type { InMemoryProviderAdapterRegistry } from "@ai-gateway/orchestrator";
import type {
  CapabilityAccessPolicyProvider,
  PolicyAuthorizationContext,
} from "@ai-gateway/policy-engine";
import type {
  EmbeddingProviderAdapter,
  NormalizedEmbeddingRequest,
  NormalizedEmbeddingResult,
} from "@ai-gateway/provider-sdk";
import type { Telemetry } from "@ai-gateway/telemetry";

export interface EmbeddingRoute {
  organizationId: string;
  workspaceId?: string;
  providerId: string;
  modelId: string;
  expectedDimensions?: number;
  timeoutMs?: number;
  credentialMode?: "managed" | "none";
}

export interface EmbeddingExecutionResult extends NormalizedEmbeddingResult {
  providerId: string;
  modelId: string;
}

export class EmbeddingExecutor {
  constructor(
    private readonly routes: readonly EmbeddingRoute[],
    private readonly credentials: CredentialResolver,
    private readonly adapters: InMemoryProviderAdapterRegistry,
    private readonly telemetry: Telemetry,
    private readonly capabilityPolicy?: CapabilityAccessPolicyProvider,
    private readonly requireCapabilityPolicy = false,
  ) {
    const keys = new Set<string>();
    for (const route of routes) {
      if (!route.organizationId.trim() || !route.providerId.trim() || !route.modelId.trim()) {
        throw new Error("Embedding routes require organizationId, providerId and modelId.");
      }
      if (
        route.expectedDimensions !== undefined &&
        (!Number.isInteger(route.expectedDimensions) || route.expectedDimensions <= 0)
      ) {
        throw new Error("Embedding route expectedDimensions must be a positive integer.");
      }
      if (route.credentialMode === "none" && route.providerId !== "ollama") {
        throw new Error(
          "Credential-free embedding routes are restricted to the local Ollama adapter.",
        );
      }
      const key = route.organizationId + "|" + (route.workspaceId ?? "");
      if (keys.has(key)) {
        throw new Error("Duplicate embedding route for the same tenant scope.");
      }
      keys.add(key);
    }
  }

  async execute(
    input: string[],
    tenant: {
      organizationId: string;
      workspaceId?: string;
      projectId?: string;
      userId?: string;
    },
    authorization: PolicyAuthorizationContext,
    requestId?: string,
    signal?: AbortSignal,
  ): Promise<EmbeddingExecutionResult> {
    if (this.requireCapabilityPolicy && !this.capabilityPolicy) {
      throw new GatewayError("FORBIDDEN", "Embedding capability policy is unavailable.", false);
    }
    if (
      this.capabilityPolicy &&
      !this.capabilityPolicy.areCapabilitiesAllowed(
        {
          principalId: authorization.principalId,
          principalType: authorization.principalType,
          role: authorization.role,
          tenant: authorization.tenant,
        },
        { capabilities: ["embeddings"] },
      )
    ) {
      throw new GatewayError(
        "FORBIDDEN",
        "The authenticated principal is not authorized to use embeddings.",
        false,
        { action: "capability.use", capability: "embeddings" },
      );
    }
    if (
      !input.length ||
      input.length > 256 ||
      input.some((item) => typeof item !== "string" || !item.trim() || item.length > 32_000)
    ) {
      throw new GatewayError(
        "INVALID_SCHEMA",
        "Embedding input must contain 1–256 non-empty strings of at most 32000 characters.",
        false,
      );
    }

    const route =
      this.routes.find(
        (candidate) =>
          candidate.organizationId === tenant.organizationId &&
          candidate.workspaceId === tenant.workspaceId,
      ) ??
      this.routes.find(
        (candidate) =>
          candidate.organizationId === tenant.organizationId && candidate.workspaceId === undefined,
      );
    if (!route) {
      throw new GatewayError(
        "MODEL_SELECTION_REJECTED",
        "No embedding model is configured for the authenticated tenant scope.",
        false,
      );
    }

    const adapter = this.adapters.resolve(route.providerId) as unknown as EmbeddingProviderAdapter;
    if (typeof adapter.embed !== "function") {
      throw new GatewayError(
        "SERVICE_UNAVAILABLE",
        "The configured provider does not implement the embedding capability.",
        true,
      );
    }

    const started = Date.now();
    const credential =
      route.credentialMode === "none"
        ? { key: "", scope: "platform" as const }
        : await this.credentials.resolve(route.providerId, tenant);
    const request: NormalizedEmbeddingRequest = {
      modelId: route.modelId,
      input: [...input],
      timeoutMs: route.timeoutMs ?? 30_000,
    };
    const result = await adapter.embed(request, credential, signal);

    if (
      !Number.isInteger(result.dimensions) ||
      result.dimensions <= 0 ||
      result.embeddings.length !== input.length ||
      result.embeddings.some(
        (vector) =>
          vector.length !== result.dimensions || vector.some((value) => !Number.isFinite(value)),
      )
    ) {
      throw new GatewayError(
        "INVALID_SCHEMA",
        "Embedding provider returned an invalid vector result.",
        false,
      );
    }
    if (route.expectedDimensions !== undefined && result.dimensions !== route.expectedDimensions) {
      throw new GatewayError(
        "INVALID_SCHEMA",
        "Embedding dimensions do not match the configured vector-index contract.",
        false,
        { expectedDimensions: route.expectedDimensions, actualDimensions: result.dimensions },
      );
    }

    this.telemetry.recordMetric("embedding.execute.success", 1, {
      providerId: route.providerId,
      dimensions: String(result.dimensions),
    });
    this.telemetry.log("info", "embedding execution completed", {
      eventType: "runtimeos.embedding.completed",
      tenant: tenant.organizationId,
      ...(requestId ? { requestId } : {}),
      providerId: route.providerId,
      modelId: route.modelId,
      dimensions: result.dimensions,
      inputCount: input.length,
      latencyMs: Date.now() - started,
      outcome: "success",
    });
    return { ...result, providerId: route.providerId, modelId: route.modelId };
  }
}
