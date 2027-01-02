import { describe, expect, it } from "vitest";
import { VercelAdapterConfigError, loadVercelConfigFromEnv } from "../src/vercel-config.js";

const VALID_ENV: NodeJS.ProcessEnv = {
  GATEWAY_API_KEYS_JSON: JSON.stringify([
    { apiKey: "k1", tenant: { organizationId: "org-1" }, role: "member" },
  ]),
};

describe("loadVercelConfigFromEnv", () => {
  it("requires Redis in production", () => {
    expect(() => loadVercelConfigFromEnv({ NODE_ENV: "production" })).toThrow(
      /REDIS_URL is required/,
    );
  });

  it("defaults credential fallback to tenant-local scopes and supports explicit platform opt-in", () => {
    const defaults = loadVercelConfigFromEnv(VALID_ENV);
    expect(defaults.credentialFallbackPolicy).toBeUndefined();

    const configured = loadVercelConfigFromEnv({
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
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        CREDENTIAL_FALLBACK_POLICY_JSON: JSON.stringify({
          fallbacks: { organization: ["unknown"] },
        }),
      }),
    ).toThrow(/CREDENTIAL_FALLBACK_POLICY_JSON is invalid/);
  });

  it("requires durable PostgreSQL identity and a managed HMAC pepper in production", () => {
    expect(() =>
      loadVercelConfigFromEnv({
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
      }),
    ).toThrow(/DATABASE_URL is required when IDENTITY_STORE_STORAGE=postgres/);
    expect(() =>
      loadVercelConfigFromEnv({
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
        DATABASE_URL: "postgres://localhost/runtimeos",
      }),
    ).toThrow(/GATEWAY_IDENTITY_PEPPER must be configured/);
  });

  it("rejects invalid identity-store modes and production bootstrap identity", () => {
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        IDENTITY_STORE_STORAGE: "memory",
      }),
    ).toThrow(/IDENTITY_STORE_STORAGE must be/);
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost",
        DATABASE_URL: "postgres://localhost/runtimeos",
        GATEWAY_IDENTITY_PEPPER: "01234567890123456789012345678901",
        IDENTITY_STORE_STORAGE: "bootstrap",
      }),
    ).toThrow(/Production requires IDENTITY_STORE_STORAGE=postgres/);
  });

  it("rejects bootstrap API keys when PostgreSQL identity is selected", () => {
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        IDENTITY_STORE_STORAGE: "postgres",
        DATABASE_URL: "postgres://localhost/runtimeos",
        GATEWAY_IDENTITY_PEPPER: "01234567890123456789012345678901",
      }),
    ).toThrow(/GATEWAY_API_KEYS_JSON is bootstrap-only/);
  });

  it("requires PostgreSQL-backed versioned configuration in production", () => {
    expect(() =>
      loadVercelConfigFromEnv({
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
        DATABASE_URL: "postgres://localhost/runtimeos",
        GATEWAY_IDENTITY_PEPPER: "runtimeos-test-pepper-with-at-least-32-bytes",
        GATEWAY_CONFIG_STORAGE: "file",
        GATEWAY_CONFIG_PATH: "/tmp/runtimeos-config.json",
      }),
    ).toThrow(/Production requires GATEWAY_CONFIG_STORAGE=postgres/);
  });

  it("rejects invalid config-store modes and conflicting storage settings", () => {
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        GATEWAY_CONFIG_STORAGE: "remote",
      }),
    ).toThrow(/GATEWAY_CONFIG_STORAGE must be/);
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        GATEWAY_CONFIG_STORAGE: "defaults",
        GATEWAY_CONFIG_PATH: "/tmp/config.json",
      }),
    ).toThrow(/cannot be combined/);
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        GATEWAY_CONFIG_STORAGE: "file",
      }),
    ).toThrow(/GATEWAY_CONFIG_PATH is required/);
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        GATEWAY_CONFIG_STORAGE: "postgres",
        GATEWAY_CONFIG_PATH: "/tmp/config.json",
        DATABASE_URL: "postgres://localhost/runtimeos",
      }),
    ).toThrow(/cannot be combined/);
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        GATEWAY_CONFIG_STORAGE: "postgres",
      }),
    ).toThrow(/DATABASE_URL is required/);
  });

  it("applies documented defaults when only the required fields are set", () => {
    const config = loadVercelConfigFromEnv(VALID_ENV);
    expect(config.providerPlatformKeyEnvVars).toEqual({
      groq: "GROQ_PLATFORM_API_KEY",
      "nvidia-nim": "NVIDIA_NIM_PLATFORM_API_KEY",
    });
    expect(config.apiKeys).toHaveLength(1);
    expect(config.credentialPriority).toEqual([]);
    expect(config.gatewayConfigPath).toBeUndefined();
    expect(config.configStore).toEqual({
      storage: "defaults",
      configKey: "gateway",
      pollIntervalMs: 1_000,
    });
    expect(config.identityStore).toMatchObject({
      storage: "bootstrap",
      poolMax: 10,
      audience: "runtimeos.gateway",
    });
  });

  it("reads every overridable field from the environment", () => {
    const config = loadVercelConfigFromEnv({
      ...VALID_ENV,
      GATEWAY_CONFIG_PATH: "/etc/ai-gateway/config.json",
      GROQ_PLATFORM_API_KEY_ENV_VAR: "MY_GROQ_KEY",
      NVIDIA_NIM_PLATFORM_API_KEY_ENV_VAR: "MY_NIM_KEY",
      CREDENTIAL_PRIORITY: "user, platform",
      RATE_LIMIT_REQUESTS_PER_WINDOW: "10",
      RATE_LIMIT_WINDOW_MS: "1000",
      CACHE_TTL_MS: "5000",
      CACHE_INCLUDE_TENANT: "false",
      GATEWAY_CONFIG_KEY: "tenant-gateway",
      GATEWAY_CONFIG_POLL_INTERVAL_MS: "500",
      IDENTITY_STORE_POOL_MAX: "20",
      GATEWAY_IDENTITY_AUDIENCE: "runtimeos.test",
    });
    expect(config.gatewayConfigPath).toBe("/etc/ai-gateway/config.json");
    expect(config.providerPlatformKeyEnvVars).toEqual({
      groq: "MY_GROQ_KEY",
      "nvidia-nim": "MY_NIM_KEY",
    });
    expect(config.credentialPriority).toEqual(["user", "platform"]);
    expect(config.rateLimit).toEqual({
      requestsPerWindow: 10,
      windowMs: 1000,
    });
    expect(config.cache).toEqual({
      ttlMs: 5000,
      includeTenantInKey: false,
    });
    expect(config.configStore).toEqual({
      storage: "file",
      configKey: "tenant-gateway",
      pollIntervalMs: 500,
    });
    expect(config.identityStore).toMatchObject({
      poolMax: 20,
      audience: "runtimeos.test",
    });
  });

  it("validates PostgreSQL configuration and accepts it without bootstrap keys", () => {
    const config = loadVercelConfigFromEnv({
      NODE_ENV: "production",
      REDIS_URL: "redis://localhost:6379",
      DATABASE_URL: "postgres://localhost/runtimeos",
      GATEWAY_IDENTITY_PEPPER: "runtimeos-test-pepper-with-at-least-32-bytes",
    });
    expect(config.identityStore?.storage).toBe("postgres");
    expect(config.configStore?.storage).toBe("postgres");
    expect(config.apiKeys).toEqual([]);
  });

  it("has no http section (no listen concept under Vercel)", () => {
    expect(loadVercelConfigFromEnv(VALID_ENV)).not.toHaveProperty("http");
  });

  it("throws for missing, malformed, invalid, and empty bootstrap API keys", () => {
    expect(() => loadVercelConfigFromEnv({})).toThrow(VercelAdapterConfigError);
    expect(() => loadVercelConfigFromEnv({ GATEWAY_API_KEYS_JSON: "{not json" })).toThrow(
      /not valid JSON/,
    );
    expect(() =>
      loadVercelConfigFromEnv({
        GATEWAY_API_KEYS_JSON: JSON.stringify([{ apiKey: "k1" }]),
      }),
    ).toThrow(/does not match/);
    expect(() => loadVercelConfigFromEnv({ GATEWAY_API_KEYS_JSON: "[]" })).toThrow(
      /at least one API key/,
    );
    expect(loadVercelConfigFromEnv({ GATEWAY_ALLOW_DEV_DEFAULTS: "true" }).apiKeys[0]?.apiKey).toBe(
      "dev-local-only-insecure-key",
    );
  });

  it("rejects invalid credential priorities, booleans, and numeric settings", () => {
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        CREDENTIAL_PRIORITY: "not-a-real-scope",
      }),
    ).toThrow(VercelAdapterConfigError);
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        CACHE_INCLUDE_TENANT: "maybe",
      }),
    ).toThrow(/CACHE_INCLUDE_TENANT/);
    for (const value of ["0", "-1", "1.5", "NaN"]) {
      expect(() =>
        loadVercelConfigFromEnv({
          ...VALID_ENV,
          RATE_LIMIT_REQUESTS_PER_WINDOW: value,
        }),
      ).toThrow(/must be a positive integer/);
    }
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        RATE_LIMIT_WINDOW_MS: "bad",
      }),
    ).toThrow(/must be a positive integer/);
    expect(() => loadVercelConfigFromEnv({ ...VALID_ENV, CACHE_TTL_MS: "0" })).toThrow(
      /must be a positive integer/,
    );
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        GATEWAY_CONFIG_POLL_INTERVAL_MS: "0",
      }),
    ).toThrow(/must be a positive integer/);
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        IDENTITY_STORE_POOL_MAX: "-2",
      }),
    ).toThrow(/must be a positive integer/);
  });
  it("loads tenant-scoped embedding routes and opt-in local Ollama configuration", () => {
    const config = loadVercelConfigFromEnv({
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
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        EMBEDDING_ROUTES_JSON: JSON.stringify([{ organizationId: "org-1", providerId: "ollama" }]),
      }),
    ).toThrow(/EMBEDDING_ROUTES_JSON is invalid/);
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        ENABLE_OLLAMA_EMBEDDINGS: "yes",
      }),
    ).toThrow(/ENABLE_OLLAMA_EMBEDDINGS must be/);
  });

});

describe("R-20 capability access policy configuration", () => {
  it("parses tenant and principal capability grants", () => {
    const policies = [
      {
        organizationId: "org-1",
        principalType: "application",
        allowedCapabilities: ["structured_output", "tool_calling"],
        maxReasoningDepth: "moderate",
        maxContextTokens: 16_384,
      },
      {
        organizationId: "org-1",
        principalType: "application",
        principalId: "app-1",
        allowedCapabilities: ["structured_output"],
        deniedCapabilities: ["tool_calling"],
      },
    ];
    const config = loadVercelConfigFromEnv({
      ...VALID_ENV,
      CAPABILITY_ACCESS_POLICIES_JSON: JSON.stringify(policies),
    });
    expect(config.capabilityAccessPolicies).toEqual(policies);
    expect(config.requireCapabilityAccessPolicy).toBe(false);
  });

  it("requires capability policy enforcement in production PostgreSQL identity mode", () => {
    const config = loadVercelConfigFromEnv({
      NODE_ENV: "production",
      REDIS_URL: "redis://localhost:6379",
      DATABASE_URL: "postgres://localhost/runtimeos",
      GATEWAY_IDENTITY_PEPPER: "runtimeos-test-pepper-with-at-least-32-bytes",
    });
    expect(config.requireCapabilityAccessPolicy).toBe(true);
    expect(config.capabilityAccessPolicies).toEqual([]);
  });

  it("rejects malformed capability policy JSON and unknown capabilities", () => {
    expect(() =>
      loadVercelConfigFromEnv({
        ...VALID_ENV,
        CAPABILITY_ACCESS_POLICIES_JSON: "{invalid",
      }),
    ).toThrow(/not valid JSON/);
    expect(() =>
      loadVercelConfigFromEnv({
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
  const config = loadVercelConfigFromEnv({
    ...VALID_ENV,
    BUDGET_POLICIES_JSON: JSON.stringify(policies),
  });
  expect(config.budgetPolicies).toEqual(policies);
  expect(config.budgetEnforcementMode).toBeUndefined();
});

it("validates budget enforcement mode and policy schema", () => {
  expect(() =>
    loadVercelConfigFromEnv({ ...VALID_ENV, BUDGET_ENFORCEMENT_MODE: "automatic" }),
  ).toThrow(/BUDGET_ENFORCEMENT_MODE must be/);
  expect(() => loadVercelConfigFromEnv({ ...VALID_ENV, BUDGET_POLICIES_JSON: "{invalid" })).toThrow(
    /not valid JSON/,
  );
  expect(() =>
    loadVercelConfigFromEnv({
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
    const config = loadVercelConfigFromEnv({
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
    expect(() => loadVercelConfigFromEnv({
      ...VALID_ENV,
      AGENT_TASK_ACCESS_POLICIES_JSON: JSON.stringify([policy]),
    })).toThrow(/AGENT_TASK_POLICY_VERSION is required/);
    expect(() => loadVercelConfigFromEnv({
      ...VALID_ENV,
      AGENT_TASK_ACCESS_POLICIES_JSON: JSON.stringify([{ ...policy, agentId: "Research" }]),
      AGENT_TASK_POLICY_VERSION: "agent-policy-v1",
    })).toThrow(/AGENT_TASK_ACCESS_POLICIES_JSON is invalid/);
    expect(() => loadVercelConfigFromEnv({
      ...VALID_ENV,
      AGENT_TASK_POLICY_VERSION: "agent-policy-v1",
    })).toThrow(/cannot be set without AGENT_TASK_ACCESS_POLICIES_JSON/);
  });

