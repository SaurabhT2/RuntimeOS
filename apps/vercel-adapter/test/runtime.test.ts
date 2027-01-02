import { DEFAULT_GATEWAY_CONFIG } from "@ai-gateway/config";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const VALID_ENV = {
  GATEWAY_API_KEYS_JSON: JSON.stringify([
    { apiKey: "k1", tenant: { organizationId: "org-1" }, role: "member" },
  ]),
};

let originalEnv: NodeJS.ProcessEnv;

beforeEach(() => {
  originalEnv = { ...process.env };
  vi.resetModules();
});

afterEach(() => {
  vi.doUnmock("pg");
  process.env = originalEnv;
});

describe("runtime.getWarmInstance (warm-instance bootstrap + router singleton)", () => {
  it("bootstraps once and reuses the same GatewayApp and Router across calls", async () => {
    process.env = { ...process.env, ...VALID_ENV };
    delete process.env.DATABASE_URL;
    delete process.env.GATEWAY_CONFIG_STORAGE;
    delete process.env.IDENTITY_STORE_STORAGE;
    delete process.env.BUDGET_ENFORCEMENT_MODE;
    const { getWarmInstance } = await import("../src/runtime.js");

    const first = await getWarmInstance();
    const second = await getWarmInstance();

    expect(second.app).toBe(first.app);
    expect(second.router).toBe(first.router);
  });

  it("injects PostgreSQL-backed identity and keeps durable authentication authoritative", async () => {
    process.env = {
      ...process.env,
      NODE_ENV: "test",
      IDENTITY_STORE_STORAGE: "postgres",
      DATABASE_URL: "postgres://runtimeos:runtimeos@localhost:5432/runtimeos_test",
      GATEWAY_IDENTITY_PEPPER: "r04-test-pepper-with-at-least-32-bytes",
    };
    delete process.env.GATEWAY_API_KEYS_JSON;
    const poolQuery = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    const poolEnd = vi.fn().mockResolvedValue(undefined);
    vi.doMock("pg", () => ({
      Pool: class {
        query = poolQuery;
        end = poolEnd;
      },
    }));
    const { getWarmInstance } = await import("../src/runtime.js");
    const instance = await getWarmInstance();
    const apiKey =
      "rtos_11111111-1111-4111-8111-111111111111.abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

    expect(() => instance.app.auth.authenticate(apiKey)).toThrow(
      /asynchronous principal authentication is required/,
    );
    await expect(
      instance.app.auth.authenticateAsync(apiKey, { organizationId: "org-r04" }),
    ).rejects.toMatchObject({ code: "CREDENTIAL_INVALID" });
    expect(poolQuery).toHaveBeenCalledTimes(7);
    expect(poolQuery).toHaveBeenCalledWith("SELECT request_id FROM runtimeos_budget_usage LIMIT 0");
    expect(poolQuery).toHaveBeenCalledWith("SELECT run_id, tenant_id, workspace_id, principal_id, revision, checkpoint FROM runtimeos_agent_runs LIMIT 0");
    expect(instance.app.agentRunStore).toBeDefined();
    await expect(
      instance.app.agentRunStore?.get("missing-run", {
        tenantId: "org-r04",
        workspaceId: "ws-r04",
        principalId: "principal-r04",
      }),
    ).resolves.toBeNull();
    expect(poolQuery).toHaveBeenCalledTimes(8);
    await instance.app.budgetLedger?.recordSpend(
      { organizationId: "org-r04", workspaceId: "ws-r04" },
      "groq",
      0.01,
      { requestId: "r24-runtime-write", applicationId: "app-r04", modelId: "llama-3.3-70b" },
    );
    expect(poolQuery).toHaveBeenCalledTimes(9);
    expect(poolQuery).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO runtimeos_budget_usage"),
      expect.any(Array),
    );
    expect(poolEnd).not.toHaveBeenCalled();
    vi.doUnmock("pg");
  });

  it("loads durable versioned configuration alongside the agent run store", async () => {
    process.env = {
      ...process.env,
      NODE_ENV: "test",
      GATEWAY_CONFIG_STORAGE: "postgres",
      DATABASE_URL: "postgres://runtimeos:runtimeos@localhost:5432/runtimeos_test",
      GATEWAY_API_KEYS_JSON: VALID_ENV.GATEWAY_API_KEYS_JSON,
    };
    delete process.env.GATEWAY_API_KEYS_JSON;
    const poolQuery = vi.fn(async (text: string) => {
      if (text.includes("SELECT v.payload FROM runtimeos_config_heads")) {
        return { rows: [{ payload: DEFAULT_GATEWAY_CONFIG }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const poolEnd = vi.fn().mockResolvedValue(undefined);
    vi.doMock("pg", () => ({
      Pool: class {
        query = poolQuery;
        end = poolEnd;
      },
    }));
    const { getWarmInstance } = await import("../src/runtime.js");
    const instance = await getWarmInstance();
    expect(instance.app.agentRunStore).toBeDefined();
    expect(poolQuery).toHaveBeenCalledWith(
      expect.stringContaining("SELECT event_id FROM runtimeos_config_events"),
    );
    expect(poolQuery).toHaveBeenCalledWith(
      expect.stringContaining("SELECT v.payload FROM runtimeos_config_heads"),
      ["gateway"],
    );
    expect(poolEnd).not.toHaveBeenCalled();
    vi.doUnmock("pg");
  });

  it("fails closed when durable budget enforcement is enabled without PostgreSQL", async () => {
    process.env = {
      ...process.env,
      NODE_ENV: "test",
      BUDGET_ENFORCEMENT_MODE: "enforcing",
      GATEWAY_API_KEYS_JSON: VALID_ENV.GATEWAY_API_KEYS_JSON,
    };
    delete process.env.DATABASE_URL;
    delete process.env.GATEWAY_API_KEYS_JSON;
    const { getWarmInstance } = await import("../src/runtime.js");
    await expect(getWarmInstance()).rejects.toThrow(
      "DATABASE_URL is required for durable budget accounting and usage reporting.",
    );
  });

  it("does not permanently cache a failed bootstrap: a later call gets a fresh attempt", async () => {
    process.env = { ...process.env, GATEWAY_API_KEYS_JSON: "" };
    const { getWarmInstance } = await import("../src/runtime.js");

    await expect(getWarmInstance()).rejects.toThrow();

    // A later invocation on this same warm instance — after, say, an
    // operator fixes the environment and redeploys — must get a real
    // chance to bootstrap rather than replaying the same stale rejection
    // forever.
    process.env = { ...process.env, ...VALID_ENV };
    await expect(getWarmInstance()).resolves.toBeDefined();
  });
});
