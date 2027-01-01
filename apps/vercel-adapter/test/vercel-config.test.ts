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

  it("requires dura¶»§q«^