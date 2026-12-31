import { describe, expect, it } from "vitest";
import { VercelAdapterConfigError, loadVercelConfigFromEnv } from "../src/vercel-config.js";

const VALID_ENV: NodeJS.ProcessEnv = {
  GATEWAY_API_KEYS_JSON: JSON.stringify([
    { apiKey: "k1", tenant: { organizationId: "org-1" }, role: "member" },
  ]),
};

describe("loadVercelConfigFromEnv", () => {
  it("requires durable PostgreSQL identity and a managed HMAC pepper in production", () => {
    expect(() =>
      loadVercelConfigFromEnv({ NODE_ENV: "production", REDIS_URL: "redis://localhost:6379" }),
    ).toThrow(/DATABASE_URL is required when IDENTITY_STORE_STORAGE=postgres/);
    expect(() =>
      loadVercelConfigFromEnv({
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
        DATABASE_URL: "postgres://localhost/runtimeos",
        VAULT_ADDR: "https://vault.example.test",
        VAULT_TOKEN: "r04-test-token",
        VAULT_TRANSIT_KEY_NAME: "runtimeos",
      }),
    ).toThrow(/GATEWAY_IDENTITY_PEPPER must be configured/);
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
  });

  it("reads every overri¶»§q«^