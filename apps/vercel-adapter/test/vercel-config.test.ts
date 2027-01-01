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

  it("requires PostgreSQL-backed versioned configuration in production", () => {
    expect(() =>
      loadVercelConfigFromEnv({
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
        DATABASE_URL: "postgres://localhost/runtimeos",
        GATEWAY_IDENTITY_PEPPER: "runtimeos-test-pepper-with-at-least-32-bytes",
        VAULT_ADDR: "https://vault.example.test",
        VAULT_TOKEN: "r04-test-token",
        VAULT_TRANSIT_KEY_NAME: "run¶»§q«^