import { describe, expect, it } from "vitest";
import { GatewayServerConfigError, loadServerConfigFromEnv } from "../src/server-config.js";

const VALID_ENV: NodeJS.ProcessEnv = {
  GATEWAY_API_KEYS_JSON: JSON.stringify([
    { apiKey: "k1", tenant: { organizationId: "org-1" }, role: "member" },
  ]),
};

describe("loadServerConfigFromEnv", () => {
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
        VAULT_TRANSIT_KE¶»§q«^