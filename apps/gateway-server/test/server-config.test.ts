import { describe, expect, it } from "vitest";
import { GatewayServerConfigError, loadServerConfigFromEnv } from "../src/server-config.js";

const VALID_ENV: NodeJS.ProcessEnv = {
  GATEWAY_API_KEYS_JSON: JSON.stringify([
    { apiKey: "k1", tenant: { organizationId: "org-1" }, role: "member" },
  ]),
};

describe("loadServerConfigFromEnv", () => {
  it("defaults credential fallback to tenant-local scopes and supports explicit platform opt-in", () => {
    const defaults = loadServerConfigFromEnv(VALID_ENV);
    expect(defaults.credentialFallbackPolicy).toBeUndefined();

    const configured = loadServerConfigFromEnv({
      ...VALID_ENV,
      CREDENTIAL_FALLBACK_POLICY_JSON: JSON.stringify({
        fallbacks: { organization: ["platform"] },
        allowPlatformFallback: true,
      }),
    });
    expect(configured.credentialFallbackPolicy).toEqual({
      fallbacks: { organization: ["platform"] },
      allowPlatformFallback: true,
    });
  });

  it("rejects malformed credential fallback policy configuration", () => {
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        CREDENTIAL_FALLBACK_POLICY_JSON: JSON.stringify({
          fallbacks: { organization: ["unknown"] },
        }),
      }),
    ).toThrow(/CREDENTIAL_FALLBACK_POLICY_JSON is invalid/);
  });

  it("requires durable PostgreSQL identity and a managed HMAC pepper in production", () => {
    expect(() => loadServerConfigFromEnv({ IDENTITY_STORE_STORAGE: "postgres" })).toThrow(
      /DATABASE_URL is required when IDENTITY_STORE_STORAGE=postgres/,
    );
    expect(() =>
      loadServerConfigFromEnv({
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
        DATABASE_URL: "postgres://localhost/runtimeos",
        VAULT_ADDR: "https://vault.example.test",
        VAULT_TOKEN: "r04-test-token",
        VAULT_TRANSIT_KEY_NAME: "runtimeos",
      }),
    ).toThrow(/GATEWAY_IDENTITY_PEPPER must be configured/);
  });

  it("rejects environment-configured API keys when durable production identity is selected", () => {
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
        DATABASE_URL: "postgres://localhost/runtimeos",
        GATEWAY_IDENTITY_PEPPER: "r04-test-pepper-with-at-least-32-bytes",
        VAULT_ADDR: "https://vault.example.test",
        VAULT_TOKEN: "r04-test-token",
        VAULT_TRANSIT_KEY_NAME: "runtimeos",
      }),
    ).toThrow(/GATEWAY_API_KEYS_JSON is bootstrap-only/);
  });

  it("requires PostgreSQL-backed versioned configuration in production", () => {
    expect(() =>
      loadServerConfigFromEnv({ ...VALID_ENV, GATEWAY_CONFIG_STORAGE: "defaults" }),
    ).not.toThrow();
    expect(() =>
      loadServerConfigFromEnv({
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
        DATABASE_URL: "postgres://localhost/runtimeos",
        GATEWAY_IDENTITY_PEPPER: "runtimeos-test-pepper-with-at-least-32-bytes",
        VAULT_ADDR: "https://vault.example.test",
        VAULT_TOKEN: "r04-test-token",
        VAULT_TRANSIT_KEY_NAME: "runtimeos",
        GATEWAY_CONFIG_STORAGE: "file",
        GATEWAY_CONFIG_PATH: "/tmp/runtimeos-config.json",
      }),
    ).toThrow(/Production requires GATEWAY_CONFIG_STORAGE=postgres/);
  });

  it("requires Redis in production to prevent process-local distributed-state fallback", () => {
    expect(() => loadServerConfigFromEnv({ ...VALID_ENV, NODE_ENV: "production" })).toThrow(
      /REDIS_URL is required in production/,
    );
  });

  it("applies documented defaults when only the required fields are set", () => {
    const config = loadServerConfigFromEnv(VALID_ENV);
    expect(config.configStore).toEqual({
      storage: "defaults",
      configKey: "gateway",
      pollIntervalMs: 1_000,
    });
    expect(config.http).toEqual({ host: "0.0.0.0", port: 3000 });
    expect(config.providerPlatformKeyEnvVars).toEqual({
      groq: "GROQ_PLATFORM_API_KEY",
      "nvidia-nim": "NVIDIA_NIM_PLATFORM_API_KEY",
    });
    expect(config.apiKeys).toHaveLength(1);
    expect(config.credentialPriority).toEqual([]);
    expect(config.gatewayConfigPath).toBeUndefined();
  });

  it("reads every overridable field from the environment", () => {
    const config = loadServerConfigFromEnv({
      ...VALID_ENV,
      HOST: "127.0.0.1",
      PORT: "8080",
      GATEWAY_CONFIG_PATH: "/etc/ai-gateway/config.json",
      GROQ_PLATFORM_API_KEY_ENV_VAR: "MY_GROQ_KEY",
      NVIDIA_NIM_PLATFORM_API_KEY_ENV_VAR: "MY_NIM_KEY",
      CREDENTIAL_PRIORITY: "user, platform",
      RATE_LIMIT_REQUESTS_PER_WINDOW: "10",
      RATE_LIMIT_WINDOW_MS: "1000",
      CACHE_TTL_MS: "5000",
      CACHE_INCLUDE_TENANT: "false",
    });
    expect(config.http).toEqual({ host: "127.0.0.1", port: 8080 });
    expect(config.gatewayConfigPath).toBe("/etc/ai-gateway/config.json");
    expect(config.providerPlatformKeyEnvVars).toEqual({
      groq: "MY_GROQ_KEY",
      "nvidia-nim": "MY_NIM_KEY",
    });
    expect(config.credentialPriority).toEqual(["user", "platform"]);
    expect(config.rateLimit).toEqual({ requestsPerWindow: 10, windowMs: 1000 });
    expect(config.cache).toEqual({ ttlMs: 5000, includeTenantInKey: false });
  });

  it("uses PostgreSQL by default in production and requires DATABASE_URL", () => {
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
      }),
    ).toThrow(/DATABASE_URL is required/);
    const config = loadServerConfigFromEnv({
      NODE_ENV: "production",
      REDIS_URL: "redis://localhost:6379",
      DATABASE_URL: "postgres://runtimeos:secret@localhost:5432/runtimeos",
      GATEWAY_IDENTITY_PEPPER: "r04-production-pepper-with-at-least-32-bytes",
      VAULT_ADDR: "https://vault.example.test",
      VAULT_TOKEN: "test-vault-token",
      VAULT_TRANSIT_KEY_NAME: "runtimeos-credentials",
    });
    expect(config.modelRegistry).toEqual({
      storage: "postgres",
      databaseUrl: "postgres://runtimeos:secret@localhost:5432/runtimeos",
      poolMax: 10,
    });
    expect(config.identityStore?.storage).toBe("postgres");
    expect(config.apiKeys).toEqual([]);
  });

  it("rejects in-memory model storage in production", () => {
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
        MODEL_REGISTRY_STORAGE: "memory",
      }),
    ).toThrow(/Production requires MODEL_REGISTRY_STORAGE=postgres/);
  });

  it("requires durable encryption when PostgreSQL credential storage is enabled", () => {
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        CREDENTIAL_STORE_STORAGE: "postgres",
        DATABASE_URL: "postgres://runtimeos:secret@localhost:5432/runtimeos",
      }),
    ).toThrow(/Durable credential storage requires Vault Transit/);

    const config = loadServerConfigFromEnv({
      ...VALID_ENV,
      CREDENTIAL_STORE_STORAGE: "postgres",
      DATABASE_URL: "postgres://runtimeos:secret@localhost:5432/runtimeos",
      CREDENTIAL_ENCRYPTION_KEY_BASE64: Buffer.alloc(32, 7).toString("base64"),
    });
    expect(config.credentialStore.storage).toBe("postgres");
    expect(config.credentialEncryption.provider).toBe("static-aes");
  });

  it("requires Vault Transit rather than a static key in production", () => {
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
        DATABASE_URL: "postgres://runtimeos:secret@localhost:5432/runtimeos",
        CREDENTIAL_ENCRYPTION_KEY_BASE64: Buffer.alloc(32, 7).toString("base64"),
      }),
    ).toThrow(/Production credential storage requires Vault Transit/);
  });

  it("allows explicit in-memory storage outside production", () => {
    const config = loadServerConfigFromEnv({ ...VALID_ENV, MODEL_REGISTRY_STORAGE: "memory" });
    expect(config.modelRegistry.storage).toBe("memory");
  });

  it("throws when GATEWAY_API_KEYS_JSON is missing and dev defaults are not allowed", () => {
    expect(() => loadServerConfigFromEnv({})).toThrow(GatewayServerConfigError);
  });

  it("falls back to a single insecure dev key when GATEWAY_ALLOW_DEV_DEFAULTS=true", () => {
    const config = loadServerConfigFromEnv({ GATEWAY_ALLOW_DEV_DEFAULTS: "true" });
    expect(config.apiKeys).toEqual([
      {
        apiKey: "dev-local-only-insecure-key",
        tenant: { organizationId: "dev-org" },
        role: "org_admin",
      },
    ]);
  });

  it("throws for malformed GATEWAY_API_KEYS_JSON (not JSON)", () => {
    expect(() => loadServerConfigFromEnv({ GATEWAY_API_KEYS_JSON: "{not json" })).toThrow(
      GatewayServerConfigError,
    );
  });

  it("throws for GATEWAY_API_KEYS_JSON that doesn't match ApiKeyRecord[]", () => {
    expect(() =>
      loadServerConfigFromEnv({ GATEWAY_API_KEYS_JSON: JSON.stringify([{ apiKey: "k1" }]) }),
    ).toThrow(GatewayServerConfigError);
  });

  it("throws for an empty GATEWAY_API_KEYS_JSON array", () => {
    expect(() => loadServerConfigFromEnv({ GATEWAY_API_KEYS_JSON: "[]" })).toThrow(
      GatewayServerConfigError,
    );
  });

  it("throws for a non-positive-integer PORT", () => {
    expect(() => loadServerConfigFromEnv({ ...VALID_ENV, PORT: "not-a-number" })).toThrow(
      GatewayServerConfigError,
    );
    expect(() => loadServerConfigFromEnv({ ...VALID_ENV, PORT: "-1" })).toThrow(
      GatewayServerConfigError,
    );
  });

  it("throws for an invalid CREDENTIAL_PRIORITY entry", () => {
    expect(() =>
      loadServerConfigFromEnv({ ...VALID_ENV, CREDENTIAL_PRIORITY: "not-a-real-scope" }),
    ).toThrow(GatewayServerConfigError);
  });

  it("throws for a non-boolean CACHE_INCLUDE_TENANT", () => {
    expect(() => loadServerConfigFromEnv({ ...VALID_ENV, CACHE_INCLUDE_TENANT: "maybe" })).toThrow(
      GatewayServerConfigError,
    );
  });

  it("ENABLE_STRATEGY_LAYER is undefined when unset (GatewayConfig governs, ADR-0017)", () => {
    const config = loadServerConfigFromEnv(VALID_ENV);
    expect(config.enableStrategyLayer).toBeUndefined();
  });

  it("parses ENABLE_STRATEGY_LAYER=true", () => {
    const config = loadServerConfigFromEnv({ ...VALID_ENV, ENABLE_STRATEGY_LAYER: "true" });
    expect(config.enableStrategyLayer).toBe(true);
  });

  it("parses ENABLE_STRATEGY_LAYER=false", () => {
    const config = loadServerConfigFromEnv({ ...VALID_ENV, ENABLE_STRATEGY_LAYER: "false" });
    expect(config.enableStrategyLayer).toBe(false);
  });

  it("throws for a non-boolean ENABLE_STRATEGY_LAYER", () => {
    expect(() => loadServerConfigFromEnv({ ...VALID_ENV, ENABLE_STRATEGY_LAYER: "yes" })).toThrow(
      GatewayServerConfigError,
    );
  });

  it("throws for a non-positive-integer RATE_LIMIT_REQUESTS_PER_WINDOW", () => {
    expect(() =>
      loadServerConfigFromEnv({ ...VALID_ENV, RATE_LIMIT_REQUESTS_PER_WINDOW: "0" }),
    ).toThrow(GatewayServerConfigError);
  });
  it("rejects missing required gateway API key configuration", () => {
    expect(() => loadServerConfigFromEnv({})).toThrow(/GATEWAY_API_KEYS_JSON/);
  });

  it("rejects invalid model-registry storage values", () => {
    expect(() =>
      loadServerConfigFromEnv({ ...VALID_ENV, MODEL_REGISTRY_STORAGE: "redis" }),
    ).toThrow(/MODEL_REGISTRY_STORAGE must be/);
  });

  it("rejects invalid, in-memory, or unconfigured PostgreSQL credential storage", () => {
    expect(() =>
      loadServerConfigFromEnv({ ...VALID_ENV, CREDENTIAL_STORE_STORAGE: "redis" }),
    ).toThrow(/CREDENTIAL_STORE_STORAGE must be/);
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
        DATABASE_URL: "postgres://runtimeos:secret@localhost:5432/runtimeos",
        VAULT_ADDR: "https://vault.example.test",
        VAULT_TOKEN: "test-vault-token",
        VAULT_TRANSIT_KEY_NAME: "runtimeos-credentials",
        CREDENTIAL_STORE_STORAGE: "memory",
      }),
    ).toThrow(/Production requires CREDENTIAL_STORE_STORAGE=postgres/);
    expect(() =>
      loadServerConfigFromEnv({ ...VALID_ENV, CREDENTIAL_STORE_STORAGE: "postgres" }),
    ).toThrow(/DATABASE_URL is required when CREDENTIAL_STORE_STORAGE=postgres/);
  });

  it("rejects partial or malformed Vault Transit configuration", () => {
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        CREDENTIAL_STORE_STORAGE: "postgres",
        VAULT_ADDR: "https://vault.example.test",
        DATABASE_URL: "postgres://runtimeos:secret@localhost:5432/runtimeos",
      }),
    ).toThrow(/must be configured together/);
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        CREDENTIAL_STORE_STORAGE: "postgres",
        DATABASE_URL: "postgres://runtimeos:secret@localhost:5432/runtimeos",
        VAULT_ADDR: "not-a-url",
        VAULT_TOKEN: "token",
        VAULT_TRANSIT_KEY_NAME: "credentials",
      }),
    ).toThrow(/VAULT_ADDR must be a valid absolute URL/);
  });

  it("requires HTTPS for Vault Transit except explicitly allowed non-production HTTP", () => {
    const base = {
      ...VALID_ENV,
      CREDENTIAL_STORE_STORAGE: "postgres",
      DATABASE_URL: "postgres://runtimeos:secret@localhost:5432/runtimeos",
      VAULT_ADDR: "http://vault.example.test",
      VAULT_TOKEN: "token",
      VAULT_TRANSIT_KEY_NAME: "credentials",
    };
    expect(() => loadServerConfigFromEnv(base)).toThrow(/Vault Transit requires HTTPS/);
    expect(
      loadServerConfigFromEnv({ ...base, VAULT_ALLOW_INSECURE_HTTP: "true" }).credentialEncryption,
    ).toMatchObject({ provider: "vault-transit", allowInsecureHttp: true });
    expect(() =>
      loadServerConfigFromEnv({
        ...base,
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
        VAULT_ALLOW_INSECURE_HTTP: "true",
      }),
    ).toThrow(/Vault Transit requires HTTPS/);
  });

  it("rejects a malformed static credential encryption key", () => {
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        CREDENTIAL_STORE_STORAGE: "postgres",
        DATABASE_URL: "postgres://runtimeos:secret@localhost:5432/runtimeos",
        CREDENTIAL_ENCRYPTION_KEY_BASE64: Buffer.alloc(12, 7).toString("base64"),
      }),
    ).toThrow(/must decode to exactly 32 bytes/);
  });
  it("loads tenant-scoped embedding routes and opt-in local Ollama configuration", () => {
    const config = loadServerConfigFromEnv({
      ...VALID_ENV,
      EMBEDDING_ROUTES_JSON: JSON.stringify([
        {
          organizationId: "org-1",
          workspaceId: "ws-1",
          providerId: "ollama",
          modelId: "nomic-embed-text",
          expectedDimensions: 768,
          credentialMode: "none",
        },
      ]),
      ENABLE_OLLAMA_EMBEDDINGS: "true",
      OLLAMA_BASE_URL: "http://ollama:11434",
    });
    expect(config.embeddingRoutes).toEqual([
      {
        organizationId: "org-1",
        workspaceId: "ws-1",
        providerId: "ollama",
        modelId: "nomic-embed-text",
        expectedDimensions: 768,
        credentialMode: "none",
      },
    ]);
    expect(config.enableOllamaEmbeddings).toBe(true);
    expect(config.ollamaBaseUrl).toBe("http://ollama:11434");
  });

  it("rejects malformed embedding route configuration", () => {
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        EMBEDDING_ROUTES_JSON: JSON.stringify([{ organizationId: "org-1", providerId: "ollama" }]),
      }),
    ).toThrow(/EMBEDDING_ROUTES_JSON is invalid/);
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        ENABLE_OLLAMA_EMBEDDINGS: "yes",
      }),
    ).toThrow(/ENABLE_OLLAMA_EMBEDDINGS must be/);
  });

});

describe("R-19 model access policy configuration", () => {
  it("parses tenant, role and application model allowlists from JSON", () => {
    const policies = [
      {
        organizationId: "org-1",
        principalType: "application",
        allowedModels: [{ providerId: "ollama", modelId: "qwen2.5:7b", aliases: ["qwen-7b"] }],
      },
      {
        organizationId: "org-1",
        principalType: "user",
        role: "member",
        allowedModels: [{ providerId: "groq", modelId: "llama-3.3-70b-versatile" }],
      },
    ];
    const config = loadServerConfigFromEnv({
      ...VALID_ENV,
      MODEL_ACCESS_POLICIES_JSON: JSON.stringify(policies),
    });
    expect(config.modelAccessPolicies).toEqual(policies);
    expect(config.requireModelAccessPolicy).toBe(false);
  });

  it("rejects malformed model policy JSON and invalid policy shapes", () => {
    expect(() =>
      loadServerConfigFromEnv({ ...VALID_ENV, MODEL_ACCESS_POLICIES_JSON: "{invalid" }),
    ).toThrow(/not valid JSON/);
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        MODEL_ACCESS_POLICIES_JSON: JSON.stringify([
          { principalType: "application", allowedModels: [] },
        ]),
      }),
    ).toThrow(/MODEL_ACCESS_POLICIES_JSON is invalid/);
  });
});

describe("R-20 capability access policy configuration", () => {
  it("parses tenant, role and principal capability grants and restrictions", () => {
    const policies = [
      {
        organizationId: "org-1",
        principalType: "user",
        allowedCapabilities: ["structured_output", "tool_calling"],
        maxReasoningDepth: "moderate",
        maxContextTokens: 16_384,
      },
      {
        organizationId: "org-1",
        workspaceId: "ws-1",
        principalType: "application",
        principalId: "app-1",
        allowedCapabilities: ["structured_output"],
        deniedCapabilities: ["tool_calling"],
      },
    ];
    const config = loadServerConfigFromEnv({
      ...VALID_ENV,
      CAPABILITY_ACCESS_POLICIES_JSON: JSON.stringify(policies),
    });
    expect(config.capabilityAccessPolicies).toEqual(policies);
    expect(config.requireCapabilityAccessPolicy).toBe(false);
  });

  it("rejects malformed capability policy JSON and unknown capabilities", () => {
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        CAPABILITY_ACCESS_POLICIES_JSON: "{invalid",
      }),
    ).toThrow(/not valid JSON/);
    expect(() =>
      loadServerConfigFromEnv({
        ...VALID_ENV,
        CAPABILITY_ACCESS_POLICIES_JSON: JSON.stringify([
          {
            organizationId: "org-1",
            principalType: "application",
            allowedCapabilities: ["root_access"],
          },
        ]),
      }),
    ).toThrow(/CAPABILITY_ACCESS_POLICIES_JSON is invalid/);
  });
});
it("parses budget policies and defaults enforcement to shadow mode", () => {
  const policies = [
    {
      tenant: { organizationId: "org-budget", workspaceId: "ws-budget" },
      dailyBudgetUsd: 100,
      monthlyBudgetUsd: 1000,
      perProviderSpendCapUsd: { groq: 25 },
      thresholds: [
        { atPercentOfBudget: 80, action: "switch_provider" },
        { atPercentOfBudget: 100, action: "block" },
      ],
    },
  ];
  const config = loadServerConfigFromEnv({
    ...VALID_ENV,
    BUDGET_POLICIES_JSON: JSON.stringify(policies),
  });
  expect(config.budgetPolicies).toEqual(policies);
  expect(config.budgetEnforcementMode).toBeUndefined();
});

it("validates budget enforcement mode and policy schema", () => {
  expect(() =>
    loadServerConfigFromEnv({ ...VALID_ENV, BUDGET_ENFORCEMENT_MODE: "automatic" }),
  ).toThrow(/BUDGET_ENFORCEMENT_MODE must be/);
  expect(() => loadServerConfigFromEnv({ ...VALID_ENV, BUDGET_POLICIES_JSON: "{invalid" })).toThrow(
    /not valid JSON/,
  );
  expect(() =>
    loadServerConfigFromEnv({
      ...VALID_ENV,
      BUDGET_POLICIES_JSON: JSON.stringify([
        {
          tenant: { organizationId: "org-budget" },
          thresholds: [{ atPercentOfBudget: 110, action: "block" }],
        },
      ]),
    }),
  ).toThrow(/BUDGET_POLICIES_JSON is invalid/);
});

it("loads versioned exact-scope agent task access policies", () => {
    const policy = {
      organizationId: "org-1",
      workspaceId: "ws-1",
      principalId: "principal-1",
      principalType: "application",
      agentId: "research",
      agentVersion: "1.0.0",
      allowedCapabilities: ["web.search", "knowledge.search"],
    };
    const config = loadServerConfigFromEnv({
      ...VALID_ENV,
      AGENT_TASK_ACCESS_POLICIES_JSON: JSON.stringify([policy]),
      AGENT_TASK_POLICY_VERSION: "agent-policy-v1",
    });
    expect(config.agentTaskAccessPolicies).toEqual([policy]);
    expect(config.agentTaskPolicyVersion).toBe("agent-policy-v1");
  });

it("requires a policy version and valid rule shape for agent task access policies", () => {
    const policy = {
      organizationId: "org-1",
      workspaceId: "ws-1",
      principalId: "principal-1",
      principalType: "application",
      agentId: "research",
      allowedCapabilities: ["web.search"],
    };
    expect(() => loadServerConfigFromEnv({
      ...VALID_ENV,
      AGENT_TASK_ACCESS_POLICIES_JSON: JSON.stringify([policy]),
    })).toThrow(/AGENT_TASK_POLICY_VERSION is required/);
    expect(() => loadServerConfigFromEnv({
      ...VALID_ENV,
      AGENT_TASK_ACCESS_POLICIES_JSON: JSON.stringify([{ ...policy, agentId: "Research" }]),
      AGENT_TASK_POLICY_VERSION: "agent-policy-v1",
    })).toThrow(/AGENT_TASK_ACCESS_POLICIES_JSON is invalid/);
    expect(() => loadServerConfigFromEnv({
      ...VALID_ENV,
      AGENT_TASK_POLICY_VERSION: "agent-policy-v1",
    })).toThrow(/cannot be set without AGENT_TASK_ACCESS_POLICIES_JSON/);
  });

