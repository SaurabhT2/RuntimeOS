import { z } from "zod";
import {
  CREDENTIAL_SCOPES,
  credentialFallbackPolicySchema,
  type CredentialScope,
} from "@ai-gateway/config";
import { ROLES, type ApiKeyRecord, type Role } from "@ai-gateway/middleware";
import type { GatewayRuntimeConfig } from "@ai-gateway/gateway-runtime";

/**
 * `apps/gateway-server`'s own bootstrap-level configuration — distinct
 * from `@ai-gateway/config`'s `GatewayConfig` (architecture §10.6, frozen
 * EM-1). `GatewayConfig` covers tenant/admin-facing routing/reliability
 * policy; it has no section for *this process's* own concerns (listen
 * address, which env var holds which provider's platform key, API-key
 * records, rate-limit/cache tuning) — the same gap ADR-0006 (`policy-engine`)
 * and ADR-0009 (`middleware`) already documented one layer down. Per both
 * ADRs' own resolution ("a future composition root would populate these
 * same constructor options from an extended config schema"), this file
 * *is* that composition root, and these are exactly the constructor
 * options ADR-0009 anticipated — not a `GatewayConfig` schema change.
 *
 * `GatewayServerConfig` extends `@ai-gateway/gateway-runtime`'s
 * `GatewayRuntimeConfig` with exactly one addition: `http` (listen
 * address/port), which only this app's own `createServer().listen()`
 * call needs — `bootstrap()` never reads it (see `gateway-runtime`'s
 * README, "Why `GatewayRuntimeConfig` has no `http` section").
 *
 * Every field is loaded from `process.env` and validated with Zod at
 * startup: an invalid or missing required value throws before the server
 * ever starts listening (fail-fast, no silent configuration failure).
 */

export interface GatewayServerConfig extends GatewayRuntimeConfig {
  configStore: NonNullable<GatewayRuntimeConfig["configStore"]>;
  modelRegistry: {
    storage: "memory" | "postgres";
    databaseUrl?: string;
    poolMax: number;
  };
  credentialStore: {
    storage: "memory" | "postgres";
  };
  credentialEncryption:
    | { provider: "ephemeral" }
    | { provider: "static-aes"; keyBase64: string }
    | {
        provider: "vault-transit";
        address: string;
        token: string;
        keyName: string;
        namespace?: string;
        allowInsecureHttp: boolean;
      };
  http: {
    host: string;
    port: number;
  };
}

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

const modelAccessRuleSchema = z.object({
  organizationId: z.string().min(1),
  workspaceId: z.string().min(1).optional(),
  projectId: z.string().min(1).optional(),
  principalType: z.enum(["user", "application"]),
  role: z.enum(ROLES as unknown as [Role, ...Role[]]).optional(),
  principalId: z.string().min(1).optional(),
  allowedModels: z.array(
    z.object({
      providerId: z.string().min(1),
      modelId: z.string().min(1),
      aliases: z.array(z.string().min(1)).optional(),
    }),
  ),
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

/** Thrown for any missing/invalid startup configuration — always caught at `index.ts`'s top level and reported before process exit, never left to surface as an unhandled rejection. */
export class GatewayServerConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GatewayServerConfigError";
  }
}

function requireEnv(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value === "") {
    throw new GatewayServerConfigError(
      `Required environment variable "${name}" is not set. Refusing to start with an incomplete configuration.`,
    );
  }
  return value;
}

function parseJsonEnv(env: NodeJS.ProcessEnv, name: string): unknown {
  const raw = requireEnv(env, name);
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new GatewayServerConfigError(
      `Environment variable "${name}" is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Loads and validates every `GatewayServerConfig` field from `process.env`.
 * Throws {@link GatewayServerConfigError} — synchronously, before any
 * network listener is opened — on the first missing/invalid value, per
 * this milestone's "no silent configuration failures, fail-fast" mandate.
 *
 * Recognized variables:
 * - `HOST` (default `"0.0.0.0"`)
 * - `PORT` (default `3000`)
 * - `GATEWAY_CONFIG_PATH` (optional)
 * - `GROQ_PLATFORM_API_KEY_ENV_VAR` (default `"GROQ_PLATFORM_API_KEY"`) —
 *   the *name* of the env var holding the actual key, matching
 *   `PlatformScopeResolver`'s own indirection; the actual key env var
 *   itself is read later, by `credential-resolver`'s `EnvSecretSource`,
 *   not by this loader.
 * - `NVIDIA_NIM_PLATFORM_API_KEY_ENV_VAR` (default `"NVIDIA_NIM_PLATFORM_API_KEY"`)
 * - `CREDENTIAL_PRIORITY` (optional, comma-separated; defaults to
 *   `DEFAULT_GATEWAY_CONFIG.credentialPriority` if omitted — resolved by
 *   the caller, not here, since that default lives in `@ai-gateway/config`)
 * - `GATEWAY_API_KEYS_JSON` (required unless `GATEWAY_ALLOW_DEV_DEFAULTS=true`) —
 *   a JSON array of `{ apiKey, tenant, role }` records.
 * - `GATEWAY_ALLOW_DEV_DEFAULTS` — set to `"true"` to fall back to a
 *   single, clearly-insecure development API key
 *   (`dev-local-only-insecure-key`) when `GATEWAY_API_KEYS_JSON` is unset.
 *   A loud warning is logged by the caller when this path is taken (see
 *   `bootstrap.ts`). Never defaults silently.
 * - `RATE_LIMIT_REQUESTS_PER_WINDOW`, `RATE_LIMIT_WINDOW_MS` (optional ints)
 * - `CACHE_TTL_MS` (optional int), `CACHE_INCLUDE_TENANT` (optional
 *   `"true"`/`"false"`, default `true`)
 * - `ENABLE_STRATEGY_LAYER` (optional `"true"`/`"false"`, v1.2/EM-8,
 *   ADR-0017) — overrides `GatewayConfig.enableStrategyLayer` when
 *   present; omit to let the loaded `GatewayConfig` (default `false`)
 *   govern.
 */
export function loadServerConfigFromEnv(env: NodeJS.ProcessEnv = process.env): GatewayServerConfig {
  const host = env.HOST ?? "0.0.0.0";
  const port = parsePositiveInt(env.PORT, 3000, "PORT");
  if (env.NODE_ENV === "production" && !env.REDIS_URL) {
    throw new GatewayServerConfigError(
      "REDIS_URL is required in production; process-local rate limits, cache, circuit breakers, and provider health are not safe across gateway instances.",
    );
  }

  const groqEnvVarName = env.GROQ_PLATFORM_API_KEY_ENV_VAR ?? "GROQ_PLATFORM_API_KEY";
  const nimEnvVarName = env.NVIDIA_NIM_PLATFORM_API_KEY_ENV_VAR ?? "NVIDIA_NIM_PLATFORM_API_KEY";

  const credentialPriorityParse = credentialPriorityEnvSchema.safeParse(env.CREDENTIAL_PRIORITY);
  if (!credentialPriorityParse.success) {
    throw new GatewayServerConfigError(
      `CREDENTIAL_PRIORITY is invalid: ${credentialPriorityParse.error.message}`,
    );
  }

  const identityStoreStorage =
    env.IDENTITY_STORE_STORAGE ?? (env.NODE_ENV === "production" ? "postgres" : "bootstrap");
  if (identityStoreStorage !== "postgres" && identityStoreStorage !== "bootstrap") {
    throw new GatewayServerConfigError('IDENTITY_STORE_STORAGE must be "postgres" or "bootstrap".');
  }
  if (env.NODE_ENV === "production" && identityStoreStorage !== "postgres") {
    throw new GatewayServerConfigError(
      "Production requires IDENTITY_STORE_STORAGE=postgres; environment-configured keys are bootstrap-only.",
    );
  }
  let apiKeys: ApiKeyRecord[];
  if (identityStoreStorage === "postgres") {
    apiKeys = [];
  } else if (env.GATEWAY_API_KEYS_JSON) {
    const parsedJson = parseJsonEnv(env, "GATEWAY_API_KEYS_JSON");
    const parsed = z.array(apiKeyRecordSchema).safeParse(parsedJson);
    if (!parsed.success) {
      throw new GatewayServerConfigError(
        `GATEWAY_API_KEYS_JSON does not match the expected ApiKeyRecord[] shape: ${parsed.error.message}`,
      );
    }
    if (parsed.data.length === 0) {
      throw new GatewayServerConfigError(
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
    throw new GatewayServerConfigError(
      "GATEWAY_API_KEYS_JSON is required (a JSON array of { apiKey, tenant, role }). " +
        "Set GATEWAY_ALLOW_DEV_DEFAULTS=true to use a single insecure local development key instead.",
    );
  }

  const modelRegistryStorage =
    env.MODEL_REGISTRY_STORAGE ?? (env.NODE_ENV === "production" ? "postgres" : "memory");
  if (modelRegistryStorage !== "memory" && modelRegistryStorage !== "postgres") {
    throw new GatewayServerConfigError('MODEL_REGISTRY_STORAGE must be "memory" or "postgres".');
  }
  if (env.NODE_ENV === "production" && modelRegistryStorage !== "postgres") {
    throw new GatewayServerConfigError(
      "Production requires MODEL_REGISTRY_STORAGE=postgres; in-memory model storage is not permitted.",
    );
  }
  if (modelRegistryStorage === "postgres" && !env.DATABASE_URL) {
    throw new GatewayServerConfigError(
      "DATABASE_URL is required when MODEL_REGISTRY_STORAGE=postgres.",
    );
  }

  const credentialStoreStorage =
    env.CREDENTIAL_STORE_STORAGE ?? (env.NODE_ENV === "production" ? "postgres" : "memory");
  if (credentialStoreStorage !== "memory" && credentialStoreStorage !== "postgres") {
    throw new GatewayServerConfigError('CREDENTIAL_STORE_STORAGE must be "memory" or "postgres".');
  }
  if (env.NODE_ENV === "production" && credentialStoreStorage !== "postgres") {
    throw new GatewayServerConfigError(
      "Production requires CREDENTIAL_STORE_STORAGE=postgres; in-memory credential storage is not permitted.",
    );
  }
  if (credentialStoreStorage === "postgres" && !env.DATABASE_URL) {
    throw new GatewayServerConfigError(
      "DATABASE_URL is required when CREDENTIAL_STORE_STORAGE=postgres.",
    );
  }

  let credentialEncryption: GatewayServerConfig["credentialEncryption"] = {
    provider: "ephemeral",
  };
  if (credentialStoreStorage === "postgres") {
    const vaultValues = [env.VAULT_ADDR, env.VAULT_TOKEN, env.VAULT_TRANSIT_KEY_NAME];
    const hasAnyVaultValue = vaultValues.some((value) => Boolean(value));
    const hasAllVaultValues = vaultValues.every((value) => Boolean(value));
    if (hasAnyVaultValue && !hasAllVaultValues) {
      throw new GatewayServerConfigError(
        "VAULT_ADDR, VAULT_TOKEN and VAULT_TRANSIT_KEY_NAME must be configured together.",
      );
    }
    if (hasAllVaultValues) {
      let vaultUrl: URL;
      try {
        vaultUrl = new URL(env.VAULT_ADDR!);
      } catch {
        throw new GatewayServerConfigError("VAULT_ADDR must be a valid absolute URL.");
      }
      const allowInsecureHttp = env.VAULT_ALLOW_INSECURE_HTTP === "true";
      if (vaultUrl.protocol !== "https:" && (!allowInsecureHttp || env.NODE_ENV === "production")) {
        throw new GatewayServerConfigError(
          "Vault Transit requires HTTPS; HTTP is permitted only when VAULT_ALLOW_INSECURE_HTTP=true outside production.",
        );
      }
      credentialEncryption = {
        provider: "vault-transit",
        address: env.VAULT_ADDR!,
        token: env.VAULT_TOKEN!,
        keyName: env.VAULT_TRANSIT_KEY_NAME!,
        namespace: env.VAULT_NAMESPACE,
        allowInsecureHttp,
      };
    } else if (env.CREDENTIAL_ENCRYPTION_KEY_BASE64) {
      const key = Buffer.from(env.CREDENTIAL_ENCRYPTION_KEY_BASE64, "base64");
      if (key.length !== 32) {
        throw new GatewayServerConfigError(
          "CREDENTIAL_ENCRYPTION_KEY_BASE64 must decode to exactly 32 bytes.",
        );
      }
      if (env.NODE_ENV === "production") {
        throw new GatewayServerConfigError(
          "Production credential storage requires Vault Transit; static AES keys are not permitted.",
        );
      }
      credentialEncryption = {
        provider: "static-aes",
        keyBase64: env.CREDENTIAL_ENCRYPTION_KEY_BASE64,
      };
    } else {
      throw new GatewayServerConfigError(
        "Durable credential storage requires Vault Transit configuration or CREDENTIAL_ENCRYPTION_KEY_BASE64 outside production.",
      );
    }
  }

  if (identityStoreStorage === "postgres" && !env.DATABASE_URL) {
    throw new GatewayServerConfigError(
      "DATABASE_URL is required when IDENTITY_STORE_STORAGE=postgres.",
    );
  }
  if (
    identityStoreStorage === "postgres" &&
    Buffer.byteLength(env.GATEWAY_IDENTITY_PEPPER ?? "", "utf8") < 32
  ) {
    throw new GatewayServerConfigError(
      "GATEWAY_IDENTITY_PEPPER must be configured with at least 32 UTF-8 bytes when IDENTITY_STORE_STORAGE=postgres.",
    );
  }
  if (identityStoreStorage === "postgres" && env.GATEWAY_API_KEYS_JSON) {
    throw new GatewayServerConfigError(
      "GATEWAY_API_KEYS_JSON is bootstrap-only and cannot be configured with IDENTITY_STORE_STORAGE=postgres.",
    );
  }

  const configStoreStorage =
    env.GATEWAY_CONFIG_STORAGE ??
    (env.NODE_ENV === "production" ? "postgres" : env.GATEWAY_CONFIG_PATH ? "file" : "defaults");
  if (!["postgres", "file", "defaults"].includes(configStoreStorage)) {
    throw new GatewayServerConfigError(
      'GATEWAY_CONFIG_STORAGE must be "postgres", "file", or "defaults".',
    );
  }
  if (env.NODE_ENV === "production" && configStoreStorage !== "postgres") {
    throw new GatewayServerConfigError(
      "Production requires GATEWAY_CONFIG_STORAGE=postgres; file/default configuration is not an approved durable control plane.",
    );
  }
  if (configStoreStorage === "postgres" && !env.DATABASE_URL) {
    throw new GatewayServerConfigError(
      "DATABASE_URL is required when GATEWAY_CONFIG_STORAGE=postgres.",
    );
  }
  if (configStoreStorage === "defaults" && env.GATEWAY_CONFIG_PATH) {
    throw new GatewayServerConfigError(
      "GATEWAY_CONFIG_PATH cannot be combined with GATEWAY_CONFIG_STORAGE=defaults.",
    );
  }
  if (configStoreStorage === "file" && !env.GATEWAY_CONFIG_PATH) {
    throw new GatewayServerConfigError(
      "GATEWAY_CONFIG_PATH is required when GATEWAY_CONFIG_STORAGE=file.",
    );
  }
  if (configStoreStorage === "postgres" && env.GATEWAY_CONFIG_PATH) {
    throw new GatewayServerConfigError(
      "GATEWAY_CONFIG_PATH cannot be combined with GATEWAY_CONFIG_STORAGE=postgres.",
    );
  }
  const modelAccessPolicies = env.MODEL_ACCESS_POLICIES_JSON
    ? z.array(modelAccessRuleSchema).safeParse(parseJsonEnv(env, "MODEL_ACCESS_POLICIES_JSON"))
    : { success: true as const, data: [] as z.infer<typeof modelAccessRuleSchema>[] };
  if (!modelAccessPolicies.success) {
    throw new GatewayServerConfigError(
      "MODEL_ACCESS_POLICIES_JSON is invalid: " + modelAccessPolicies.error.message,
    );
  }
  const capabilityAccessPolicies = env.CAPABILITY_ACCESS_POLICIES_JSON
    ? z
        .array(capabilityAccessRuleSchema)
        .safeParse(parseJsonEnv(env, "CAPABILITY_ACCESS_POLICIES_JSON"))
    : { success: true as const, data: [] as z.infer<typeof capabilityAccessRuleSchema>[] };
  if (!capabilityAccessPolicies.success) {
    throw new GatewayServerConfigError(
      "CAPABILITY_ACCESS_POLICIES_JSON is invalid: " + capabilityAccessPolicies.error.message,
    );
  }

  const credentialFallbackPolicy = env.CREDENTIAL_FALLBACK_POLICY_JSON
    ? credentialFallbackPolicySchema.safeParse(parseJsonEnv(env, "CREDENTIAL_FALLBACK_POLICY_JSON"))
    : undefined;
  if (credentialFallbackPolicy && !credentialFallbackPolicy.success) {
    throw new GatewayServerConfigError(
      "CREDENTIAL_FALLBACK_POLICY_JSON is invalid: " + credentialFallbackPolicy.error.message,
    );
  }

  const budgetPoliciesParse = env.BUDGET_POLICIES_JSON
    ? budgetPolicyListSchema.safeParse(parseJsonEnv(env, "BUDGET_POLICIES_JSON"))
    : { success: true as const, data: [] };
  if (!budgetPoliciesParse.success) {
    throw new GatewayServerConfigError(
      "BUDGET_POLICIES_JSON is invalid: " + budgetPoliciesParse.error.message,
    );
  }
  const agentTaskAccessPoliciesParse = env.AGENT_TASK_ACCESS_POLICIES_JSON
    ? agentTaskAccessPolicyListSchema.safeParse(parseJsonEnv(env, "AGENT_TASK_ACCESS_POLICIES_JSON"))
    : { success: true as const, data: [] };
  if (!agentTaskAccessPoliciesParse.success) {
    throw new GatewayServerConfigError(
      "AGENT_TASK_ACCESS_POLICIES_JSON is invalid: " + agentTaskAccessPoliciesParse.error.message,
    );
  }
  const agentTaskPolicyVersion = env.AGENT_TASK_POLICY_VERSION;
  if (agentTaskAccessPoliciesParse.data.length > 0 && !agentTaskPolicyVersion) {
    throw new GatewayServerConfigError("AGENT_TASK_POLICY_VERSION is required when agent task policies are configured.");
  }
  if (agentTaskPolicyVersion && agentTaskAccessPoliciesParse.data.length === 0) {
    throw new GatewayServerConfigError("AGENT_TASK_POLICY_VERSION cannot be set without AGENT_TASK_ACCESS_POLICIES_JSON.");
  }

  const budgetEnforcementMode = env.BUDGET_ENFORCEMENT_MODE;
  if (
    budgetEnforcementMode !== undefined &&
    budgetEnforcementMode !== "shadow" &&
    budgetEnforcementMode !== "enforcing"
  ) {
    throw new GatewayServerConfigError('BUDGET_ENFORCEMENT_MODE must be "shadow" or "enforcing".');
  }

  let embeddingRoutes: z.infer<typeof embeddingRouteListSchema> = [];
  if (env.EMBEDDING_ROUTES_JSON) {
    let raw: unknown;
    try { raw = JSON.parse(env.EMBEDDING_ROUTES_JSON); }
    catch { throw new GatewayServerConfigError("EMBEDDING_ROUTES_JSON is not valid JSON."); }
    const parsedRoutes = embeddingRouteListSchema.safeParse(raw);
    if (!parsedRoutes.success) throw new GatewayServerConfigError("EMBEDDING_ROUTES_JSON is invalid: " + parsedRoutes.error.message);
    embeddingRoutes = parsedRoutes.data;
  }
  return {
    modelAccessPolicies: modelAccessPolicies.data,
    requireModelAccessPolicy: identityStoreStorage === "postgres",
    capabilityAccessPolicies: capabilityAccessPolicies.data,
    requireCapabilityAccessPolicy: identityStoreStorage === "postgres",
    configStore: {
      storage: configStoreStorage as "postgres" | "file" | "defaults",
      configKey: env.GATEWAY_CONFIG_KEY ?? "gateway",
      pollIntervalMs: parsePositiveInt(
        env.GATEWAY_CONFIG_POLL_INTERVAL_MS,
        1_000,
        "GATEWAY_CONFIG_POLL_INTERVAL_MS",
      ),
    },
    modelRegistry: {
      storage: modelRegistryStorage,
      databaseUrl: env.DATABASE_URL,
      poolMax: parsePositiveInt(env.DATABASE_POOL_MAX, 10, "DATABASE_POOL_MAX"),
    },
    credentialStore: { storage: credentialStoreStorage },
    identityStore: {
      storage: identityStoreStorage,
      databaseUrl: env.DATABASE_URL,
      pepper: env.GATEWAY_IDENTITY_PEPPER,
      poolMax: parsePositiveInt(env.IDENTITY_STORE_POOL_MAX, 10, "IDENTITY_STORE_POOL_MAX"),
      audience: env.GATEWAY_IDENTITY_AUDIENCE ?? "runtimeos.gateway",
    },
    credentialEncryption,
    http: { host, port },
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

function parsePositiveInt(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === "") {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new GatewayServerConfigError(`${name} must be a positive integer, got "${value}".`);
  }
  return parsed;
}

function parseOptionalPositiveInt(value: string | undefined, name: string): number | undefined {
  if (value === undefined || value === "") {
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new GatewayServerConfigError(`${name} must be a positive integer, got "${value}".`);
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
  throw new GatewayServerConfigError(`${name} must be "true" or "false", got "${value}".`);
}
