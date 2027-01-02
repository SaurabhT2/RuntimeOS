import { z } from "zod";
import {
  CREDENTIAL_SCOPES,
  credentialFallbackPolicySchema,
  type CredentialScope,
} from "@ai-gateway/config";
import { ROLES, type ApiKeyRecord, type Role } from "@ai-gateway/middleware";
import type { GatewayRuntimeConfig } from "@ai-gateway/gateway-runtime";

/**
 * `apps/vercel-adapter`'s own bootstrap-level configuration loader — the
 * Vercel counterpart of `apps/gateway-server/src/server-config.ts`. Both
 * apps load and validate `process.env` independently (environment-
 * variable surface is itself a hosting-layer concern: naming, defaults,
 * and validation for *this app's own env vars* is not part of what
 * `@ai-gateway/gateway-runtime` shares — see that package's README), but
 * every recognized variable name/default/validation rule here is
 * identical to `apps/gateway-server`'s, so an operator migrating a Node
 * deployment's environment to a Vercel Project's Environment Variables
 * carries the values over unchanged.
 *
 * The result is exactly `@ai-gateway/gateway-runtime`'s
 * `GatewayRuntimeConfig` — no Vercel-specific extension of it exists (there
 * is, deliberately, no `http: { host, port }` section here, unlike
 * `apps/gateway-server`'s `GatewayServerConfig`: `bootstrap()` never reads
 * one, and Vercel owns request routing entirely, so there is nothing
 * Vercel-specific to add to the shared shape). If a genuinely
 * Vercel-specific config field is ever needed, that is the point to
 * introduce a distinct `VercelAdapterConfig extends GatewayRuntimeConfig`
 * — not before.
 */

const embeddingRouteListSchema = z.array(z.object({
  organizationId: z.string().min(1),
  workspaceId: z.string().min(1).optional(),
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  expectedDimensions: z.number().int().positive().optional(),
  timeoutMs: z.number().int().positive().optional(),
  credentialMode: z.enum(["managed", "none"]).optional(),
}));

const budgetPolicyListSchema = z.array(
  z.object({
    tenant: z.object({
      organizationId: z.string().min(1),
      workspaceId: z.string().min(1).optional(),
      projectId: z.string().min(1).optional(),
      userId: z.string().min(1).optional(),
    }),
    dailyBudgetUsd: z.number().positive().finite().optional(),
    monthlyBudgetUsd: z.number().positive().finite().optional(),
    perProviderSpendCapUsd: z.record(z.string().min(1), z.number().positive().finite()).optional(),
    thresholds: z.array(
      z.object({
        atPercentOfBudget: z.number().min(0).max(100),
        action: z.enum(["alert", "downgrade_model", "switch_provider", "block"]),
      }),
    ),
  }),
);

const apiKeyRecordSchema: z.ZodType<ApiKeyRecord> = z.object({
  apiKey: z.string().min(1),
  tenant: z.object({
    organizationId: z.string().min(1),
    workspaceId: z.string().optional(),
    projectId: z.string().optional(),
    userId: z.string().optional(),
  }),
  role: z.enum(ROLES as unknown as [Role, ...Role[]]),
});

const capabilityAccessRuleSchema = z.object({
  organizationId: z.string().min(1),
  workspaceId: z.string().min(1).optional(),
  projectId: z.string().min(1).optional(),
  principalType: z.enum(["user", "application"]),
  role: z.enum(ROLES as unknown as [Role, ...Role[]]).optional(),
  principalId: z.string().min(1).optional(),
  allowedCapabilities: z.array(
    z.enum([
      "structured_output",
      "tool_calling",
      "streaming",
      "vision_input",
      "audio_input",
      "embeddings",
      "input_text",
      "input_image",
      "input_audio",
      "input_video",
      "input_document",
      "output_text",
      "output_image",
      "output_audio",
      "output_video",
    ]),
  ),
  deniedCapabilities: z
    .array(
      z.enum([
        "structured_output",
        "tool_calling",
        "streaming",
        "vision_input",
        "audio_input",
        "embeddings",
        "input_text",
        "input_image",
        "input_audio",
        "input_video",
        "input_document",
        "output_text",
        "output_image",
        "output_audio",
        "output_video",
      ]),
    )
    .optional(),
  maxReasoningDepth: z.enum(["shallow", "moderate", "deep"]).optional(),
  maxContextTokens: z.number().int().nonnegative().safe().optional(),
});

const agentTaskAccessRuleSchema = z.object({
  organizationId: z.string().min(1),
  workspaceId: z.string().min(1),
  principalId: z.string().min(1),
  principalType: z.enum(["user", "application"]),
  agentId: z.string().regex(/^[a-z][a-z0-9-]*$/),
  agentVersion: z.string().regex(/^\d+\.\d+\.\d+$/).optional(),
  allowedCapabilities: z.array(z.string().min(1)).min(1).refine(
    (values) => new Set(values).size === values.length,
    "allowedCapabilities must not contain duplicates",
  ),
});
const agentTaskAccessPolicyListSchema = z.array(agentTaskAccessRuleSchema).min(1);

const credentialPriorityEnvSchema = z
  .string()
  .optional()
  .transform((value) => (value ? value.split(",").map((s) => s.trim()) : undefined))
  .pipe(
    z
      .array(z.enum(CREDENTIAL_SCOPES as unknown as [CredentialScope, ...CredentialScope[]]))
      .optional(),
  );

/** Thrown for any missing/invalid startup configuration. Always caught by `runtime.ts` on the first invocation of a cold instance and reported as a 500 rather than left to surface as an unhandled rejection — the Vercel-instance analogue of `GatewayServerConfigError` (never left to crash a listening process, since there is no listening process here to crash). */
export class VercelAdapterConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VercelAdapterConfigError";
  }
}

function requireEnv(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value === "") {
    throw new VercelAdapterConfigError(
      `Required environment variable "${name}" is not set. Refusing to serve requests with an incomplete configuration.`,
    );
  }
  return value;
}

function parseJsonEnv(env: NodeJS.ProcessEnv, name: string): unknown {
  const raw = requireEnv(env, name);
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new VercelAdapterConfigError(
      `Environment variable "${name}" is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Loads and validates every `GatewayRuntimeConfig` field from `process.env`.
 * Throws {@link VercelAdapterConfigError} on the first missing/invalid
 * value — called lazily by `runtime.ts` on a cold instance's first
 * invocation, mirroring `apps/gateway-server`'s "fail fast, before serving
 * any request" posture as closely as a platform-managed instance allows.
 *
 * Recognized variables (identical names/defaults/semantics to
 * `apps/gateway-server`'s loader, `http`'s `HOST`/`PORT` excepted — see
 * this file's top-level doc comment):
 * - `GATEWAY_CONFIG_PATH` (optional)
 * - `GROQ_PLATFORM_API_KEY_ENV_VAR` (default `"GROQ_PLATFORM_API_KEY"`)
 * - `NVIDIA_NIM_PLATFORM_API_KEY_ENV_VAR` (default `"NVIDIA_NIM_PLATFORM_API_KEY"`)
 * - `CREDENTIAL_PRIORITY` (optional, comma-separated)
 * - `GATEWAY_API_KEYS_JSON` (required unless `GATEWAY_ALLOW_DEV_DEFAULTS=true`)
 * - `GATEWAY_ALLOW_DEV_DEFAULTS` (`"true"` to fall back to a single,
 *   clearly-insecure development API key, `dev-local-only-insecure-key`)
 * - `RATE_LIMIT_REQUESTS_PER_WINDOW`, `RATE_LIMIT_WINDOW_MS` (optional ints)
 * - `CACHE_TTL_MS` (optional int), `CACHE_INCLUDE_TENANT` (optional
 *   `"true"`/`"false"`, default `true`)
 * - `CAPABILITY_ACCESS_POLICIES_JSON` (optional JSON array; required for
 *   successful capability authorization in production PostgreSQL identity mode)
 */
export function loadVercelConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): GatewayRuntimeConfig {
  if (env.NODE_ENV === "production" && !env.REDIS_URL) {
    throw new VercelAdapterConfigError(
      "REDIS_URL is required in production; distributed gateway state cannot use process-local fallback.",
    );
  }
  const groqEnvVarName = env.GROQ_PLATFORM_API_KEY_ENV_VAR ?? "GROQ_PLATFORM_API_KEY";
  const nimEnvVarName = env.NVIDIA_NIM_PLATFORM_API_KEY_ENV_VAR ?? "NVIDIA_NIM_PLATFORM_API_KEY";

  const credentialPriorityParse = credentialPriorityEnvSchema.safeParse(env.CREDENTIAL_PRIORITY);
  if (!credentialPriorityParse.success) {
    throw new VercelAdapterConfigError(
      `CREDENTIAL_PRIORITY is invalid: ${credentialPriorityParse.error.message}`,
    );
  }

  const identityStoreStorage =
    env.IDENTITY_STORE_STORAGE ?? (env.NODE_ENV === "production" ? "postgres" : "bootstrap");
  if (identityStoreStorage !== "postgres" && identityStoreStorage !== "bootstrap") {
    throw new VercelAdapterConfigError('IDENTITY_STORE_STORAGE must be "postgres" or "bootstrap".');
  }
  if (env.NODE_ENV === "production" && identityStoreStorage !== "postgres") {
    throw new VercelAdapterConfigError(
      "Production requires IDENTITY_STORE_STORAGE=postgres; environment-configured keys are bootstrap-only.",
    );
  }
  if (identityStoreStorage === "postgres" && !env.DATABASE_URL) {
    throw new VercelAdapterConfigError(
      "DATABASE_URL is required when IDENTITY_STORE_STORAGE=postgres.",
    );
  }
  if (
    identityStoreStorage === "postgres" &&
    Buffer.byteLength(env.GATEWAY_IDENTITY_PEPPER ?? "", "utf8") < 32
  ) {
    throw new VercelAdapterConfigError(
      "GATEWAY_IDENTITY_PEPPER must be configured with at least 32 UTF-8 bytes when IDENTITY_STORE_STORAGE=postgres.",
    );
  }
  if (identityStoreStorage === "postgres" && env.GATEWAY_API_KEYS_JSON) {
    throw new VercelAdapterConfigError(
      "GATEWAY_API_KEYS_JSON is bootstrap-only and cannot be configured with IDENTITY_STORE_STORAGE=postgres.",
    );
  }

  let apiKeys: ApiKeyRecord[];
  if (identityStoreStorage === "postgres") {
    apiKeys = [];
  } else if (env.GATEWAY_API_KEYS_JSON) {
    const parsedJson = parseJsonEnv(env, "GATEWAY_API_KEYS_JSON");
    const parsed = z.array(apiKeyRecordSchema).safeParse(parsedJson);
    if (!parsed.success) {
      throw new VercelAdapterConfigError(
        `GATEWAY_API_KEYS_JSON does not match the expected ApiKeyRecord[] shape: ${parsed.error.message}`,
      );
    }
    if (parsed.data.length === 0) {
      throw new VercelAdapterConfigError(
        "GATEWAY_API_KEYS_JSON must contain at least one API key record.",
      );
    }
    apiKeys = parsed.data;
  } else if (env.GATEWAY_ALLOW_DEV_DEFAULTS === "true") {
    apiKeys = [
      {
        apiKey: "dev-local-only-insecure-key",
        tenant: { organizationId: "dev-org" },
        role: "org_admin",
      },
    ];
  } else {
    throw new VercelAdapterConfigError(
      "GATEWAY_API_KEYS_JSON is required (a JSON array of { apiKey, tenant, role }). " +
        "Set GATEWAY_ALLOW_DEV_DEFAULTS=true to use a single insecure local development key instead.",
    );
  }

  const capabilityAccessPolicies = env.CAPABILITY_ACCESS_POLICIES_JSON
    ? z
        .array(capabilityAccessRuleSchema)
        .safeParse(parseJsonEnv(env, "CAPABILITY_ACCESS_POLICIES_JSON"))
    : { success: true as const, data: [] as z.infer<typeof capabilityAccessRuleSchema>[] };
  if (!capabilityAccessPolicies.success) {
    throw new VercelAdapterConfigError(
      `CAPABILITY_ACCESS_POLICIES_JSON is invalid: ${capabilityAccessPolicies.error.message}`,
    );
  }

  const configStoreStorage =
    env.GATEWAY_CONFIG_STORAGE ??
    (env.NODE_ENV === "production" ? "postgres" : env.GATEWAY_CONFIG_PATH ? "file" : "defaults");
  if (!["postgres", "file", "defaults"].includes(configStoreStorage)) {
    throw new VercelAdapterConfigError(
      'GATEWAY_CONFIG_STORAGE must be "postgres", "file", or "defaults".',
    );
  }
  if (env.NODE_ENV === "production" && configStoreStorage !== "postgres") {
    throw new VercelAdapterConfigError(
      "Production requires GATEWAY_CONFIG_STORAGE=postgres; file/default configuration is not an approved durable control plane.",
    );
  }
  if (configStoreStorage === "postgres" && !env.DATABASE_URL) {
    throw new VercelAdapterConfigError(
      "DATABASE_URL is required when GATEWAY_CONFIG_STORAGE=postgres.",
    );
  }
  if (configStoreStorage === "defaults" && env.GATEWAY_CONFIG_PATH) {
    throw new VercelAdapterConfigError(
      "GATEWAY_CONFIG_PATH cannot be combined with GATEWAY_CONFIG_STORAGE=defaults.",
    );
  }
  if (configStoreStorage === "file" && !env.GATEWAY_CONFIG_PATH) {
    throw new VercelAdapterConfigError(
      "GATEWAY_CONFIG_PATH is required when GATEWAY_CONFIG_STORAGE=file.",
    );
  }
  if (configStoreStorage === "postgres" && env.GATEWAY_CONFIG_PATH) {
    throw new VercelAdapterConfigError(
      "GATEWAY_CONFIG_PATH cannot be combined with GATEWAY_CONFIG_STORAGE=postgres.",
    );
  }
  const credentialFallbackPolicy = env.CREDENTIAL_FALLBACK_POLICY_JSON
    ? credentialFallbackPolicySchema.safeParse(parseJsonEnv(env, "CREDENTIAL_FALLBACK_POLICY_JSON"))
    : undefined;
  if (credentialFallbackPolicy && !credentialFallbackPolicy.success) {
    throw new VercelAdapterConfigError(
      "CREDENTIAL_FALLBACK_POLICY_JSON is invalid: " + credentialFallbackPolicy.error.message,
    );
  }

  const budgetPoliciesParse = env.BUDGET_POLICIES_JSON
    ? budgetPolicyListSchema.safeParse(parseJsonEnv(env, "BUDGET_POLICIES_JSON"))
    : { success: true as const, data: [] };
  if (!budgetPoliciesParse.success) {
    throw new VercelAdapterConfigError(
      "BUDGET_POLICIES_JSON is invalid: " + budgetPoliciesParse.error.message,
    );
  }
  const agentTaskAccessPoliciesParse = env.AGENT_TASK_ACCESS_POLICIES_JSON
    ? agentTaskAccessPolicyListSchema.safeParse(parseJsonEnv(env, "AGENT_TASK_ACCESS_POLICIES_JSON"))
    : { success: true as const, data: [] };
  if (!agentTaskAccessPoliciesParse.success) {
    throw new VercelAdapterConfigError(
      "AGENT_TASK_ACCESS_POLICIES_JSON is invalid: " + agentTaskAccessPoliciesParse.error.message,
    );
  }
  const agentTaskPolicyVersion = env.AGENT_TASK_POLICY_VERSION;
  if (agentTaskAccessPoliciesParse.data.length > 0 && !agentTaskPolicyVersion) {
    throw new VercelAdapterConfigError("AGENT_TASK_POLICY_VERSION is required when agent task policies are configured.");
  }
  if (agentTaskPolicyVersion && agentTaskAccessPoliciesParse.data.length === 0) {
    throw new VercelAdapterConfigError("AGENT_TASK_POLICY_VERSION cannot be set without AGENT_TASK_ACCESS_POLICIES_JSON.");
  }

  const budgetEnforcementMode = env.BUDGET_ENFORCEMENT_MODE;
  if (
    budgetEnforcementMode !== undefined &&
    budgetEnforcementMode !== "shadow" &&
    budgetEnforcementMode !== "enforcing"
  ) {
    throw new VercelAdapterConfigError('BUDGET_ENFORCEMENT_MODE must be "shadow" or "enforcing".');
  }

  let embeddingRoutes: z.infer<typeof embeddingRouteListSchema> = [];
  if (env.EMBEDDING_ROUTES_JSON) {
    let raw: unknown;
    try { raw = JSON.parse(env.EMBEDDING_ROUTES_JSON); }
    catch { throw new VercelAdapterConfigError("EMBEDDING_ROUTES_JSON is not valid JSON."); }
    const parsedRoutes = embeddingRouteListSchema.safeParse(raw);
    if (!parsedRoutes.success) throw new VercelAdapterConfigError("EMBEDDING_ROUTES_JSON is invalid: " + parsedRoutes.error.message);
    embeddingRoutes = parsedRoutes.data;
  }
  return {
    configStore: {
      storage: configStoreStorage as "postgres" | "file" | "defaults",
      configKey: env.GATEWAY_CONFIG_KEY ?? "gateway",
      pollIntervalMs:
        parseOptionalPositiveInt(
          env.GATEWAY_CONFIG_POLL_INTERVAL_MS,
          "GATEWAY_CONFIG_POLL_INTERVAL_MS",
        ) ?? 1_000,
    },
    gatewayConfigPath: env.GATEWAY_CONFIG_PATH,
    redisUrl: env.REDIS_URL,
    providerPlatformKeyEnvVars: {
      groq: groqEnvVarName,
      "nvidia-nim": nimEnvVarName,
    },
    credentialPriority: credentialPriorityParse.data ?? [],
    ...(credentialFallbackPolicy
      ? { credentialFallbackPolicy: credentialFallbackPolicy.data }
      : {}),
    apiKeys,
    capabilityAccessPolicies: capabilityAccessPolicies.data,
    requireCapabilityAccessPolicy: identityStoreStorage === "postgres",
    identityStore: {
      storage: identityStoreStorage,
      databaseUrl: env.DATABASE_URL,
      pepper: env.GATEWAY_IDENTITY_PEPPER,
      poolMax:
        parseOptionalPositiveInt(env.IDENTITY_STORE_POOL_MAX, "IDENTITY_STORE_POOL_MAX") ?? 10,
      audience: env.GATEWAY_IDENTITY_AUDIENCE ?? "runtimeos.gateway",
    },
    rateLimit: {
      requestsPerWindow: parseOptionalPositiveInt(
        env.RATE_LIMIT_REQUESTS_PER_WINDOW,
        "RATE_LIMIT_REQUESTS_PER_WINDOW",
      ),
      windowMs: parseOptionalPositiveInt(env.RATE_LIMIT_WINDOW_MS, "RATE_LIMIT_WINDOW_MS"),
    },
    cache: {
      ttlMs: parseOptionalPositiveInt(env.CACHE_TTL_MS, "CACHE_TTL_MS"),
      includeTenantInKey: parseOptionalBool(env.CACHE_INCLUDE_TENANT),
    },
    enableStrategyLayer: parseOptionalBool(env.ENABLE_STRATEGY_LAYER, "ENABLE_STRATEGY_LAYER"),
    embeddingRoutes,
    enableOllamaEmbeddings: parseOptionalBool(env.ENABLE_OLLAMA_EMBEDDINGS, "ENABLE_OLLAMA_EMBEDDINGS"),
    ollamaBaseUrl: env.OLLAMA_BASE_URL,
    budgetPolicies: budgetPoliciesParse.data,
    agentTaskAccessPolicies: agentTaskAccessPoliciesParse.data,
    ...(agentTaskPolicyVersion ? { agentTaskPolicyVersion } : {}),
    ...(budgetEnforcementMode ? { budgetEnforcementMode } : {}),
  };
}

function parseOptionalPositiveInt(value: string | undefined, name: string): number | undefined {
  if (value === undefined || value === "") {
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new VercelAdapterConfigError(`${name} must be a positive integer, got "${value}".`);
  }
  return parsed;
}

function parseOptionalBool(
  value: string | undefined,
  name = "CACHE_INCLUDE_TENANT",
): boolean | undefined {
  if (value === undefined || value === "") {
    return undefined;
  }
  if (value === "true") return true;
  if (value === "false") return false;
  throw new VercelAdapterConfigError(`${name} must be "true" or "false", got "${value}".`);
}
