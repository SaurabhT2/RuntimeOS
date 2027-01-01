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
    ¶»§q«^