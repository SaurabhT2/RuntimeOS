import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";
import type { GatewayApp } from "../../../src/bootstrap.js";
import { handleUsage, handleUsageSummary } from "../../../src/http/routes/usage.js";

function request(url: string, apiKey = "test-key"): IncomingMessage {
  return {
    url,
    headers: { authorization: `Bearer ${apiKey}` },
  } as unknown as IncomingMessage;
}

function response(): {
  res: ServerResponse;
  status: () => number | undefined;
  body: () => unknown;
} {
  let code: number | undefined;
  let payload: unknown;
  const res = {
    writeHead: (status: number) => {
      code = status;
    },
    end: (body: string) => {
      payload = JSON.parse(body);
    },
  } as unknown as ServerResponse;
  return { res, status: () => code, body: () => payload };
}

function app(
  ledger: unknown,
  context = {
    tenant: { organizationId: "org-a", workspaceId: "ws-a", userId: "user-a" },
    role: "workspace_admin",
    principalId: "principal-a",
    principalType: "user",
    keyId: "key-a",
  },
) {
  const auth = {
    authenticateAsync: vi.fn().mockResolvedValue(context),
    authorizeResource: vi.fn(),
  };
  return {
    auth,
    budgetLedger: ledger,
  } as unknown as GatewayApp & { auth: typeof auth };
}

describe("usage reporting routes", () => {
  it("authenticates, authorizes, filters and paginates usage records", async () => {
    const ledger = {
      durability: "durable",
      listUsage: vi.fn().mockResolvedValue({
        items: [{ requestId: "req-1", costUsd: 0.01 }],
        total: 21,
      }),
      getUsageSummary: vi.fn(),
    };
    const gateway = app(ledger);
    const reply = response();
    await handleUsage(
      request(
        "/v1/usage?organizationId=org-a&workspaceId=ws-a&applicationId=app-a&providerId=groq&limit=10&offset=20",
      ),
      reply.res,
      gateway,
    );
    expect(reply.status()).toBe(200);
    expect(reply.body()).toEqual({
      items: [{ requestId: "req-1", costUsd: 0.01 }],
      page: { limit: 10, offset: 20, total: 21 },
    });
    expect(gateway.auth.authorizeResource).toHaveBeenCalledWith(
      expect.objectContaining({ principalId: "principal-a" }),
      expect.objectContaining({
        action: "usage.read_workspace",
        resourceType: "usage",
        tenant: { organizationId: "org-a", workspaceId: "ws-a" },
      }),
    );
    expect(ledger.listUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        tenant: { organizationId: "org-a", workspaceId: "ws-a" },
        applicationId: "app-a",
        providerId: "groq",
        limit: 10,
        offset: 20,
      }),
    );
  });

  it("returns a tenant authorization error before reading another user's records", async () => {
    const ledger = {
      durability: "durable",
      listUsage: vi.fn(),
      getUsageSummary: vi.fn(),
    };
    const gateway = app(ledger);
    const reply = response();
    await handleUsage(
      request("/v1/usage?organizationId=org-a&workspaceId=ws-a&userId=user-other"),
      reply.res,
      gateway,
    );
    expect(reply.status()).toBe(403);
    expect(ledger.listUsage).not.toHaveBeenCalled();
  });

  it("returns a controlled unavailable response when the durable ledger is absent", async () => {
    const gateway = app(undefined);
    const reply = response();
    await handleUsage(request("/v1/usage?organizationId=org-a"), reply.res, gateway);
    expect(reply.status()).toBe(503);
  });

  it("allows an authenticated user to read only their own usage", async () => {
    const ledger = {
      durability: "durable",
      listUsage: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      getUsageSummary: vi.fn(),
    };
    const gateway = app(ledger);
    const reply = response();
    await handleUsage(
      request("/v1/usage?organizationId=org-a&workspaceId=ws-a&userId=user-a"),
      reply.res,
      gateway,
    );
    expect(reply.status()).toBe(200);
    expect(gateway.auth.authorizeResource).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: "usage.read_own", ownerPrincipalId: "principal-a" }),
    );
    expect(ledger.listUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        tenant: { organizationId: "org-a", workspaceId: "ws-a", userId: "user-a" },
      }),
    );
  });

  it("constrains application principals to their authenticated application partition", async () => {
    const ledger = {
      durability: "durable",
      listUsage: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      getUsageSummary: vi.fn().mockResolvedValue({
        requestCount: 0,
        totalCostUsd: 0,
        inputTokens: 0,
        outputTokens: 0,
        byProviderModel: [],
      }),
    };
    const context = {
      tenant: { organizationId: "org-a", workspaceId: "ws-a", applicationId: "app-principal" },
      role: "member",
      principalId: "app-principal",
      principalType: "application",
      keyId: "key-app",
    };
    const gateway = app(ledger, context);
    const reply = response();
    await handleUsageSummary(
      request("/v1/usage/summary?organizationId=org-a&workspaceId=ws-a"),
      reply.res,
      gateway,
    );
    expect(reply.status()).toBe(200);
    expect(gateway.auth.authorizeResource).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: "usage.read_own", ownerPrincipalId: "app-principal" }),
    );
    expect(ledger.getUsageSummary).toHaveBeenCalledWith(
      expect.objectContaining({ applicationId: "app-principal" }),
    );

    const denied = response();
    await handleUsage(
      request("/v1/usage?organizationId=org-a&workspaceId=ws-a&applicationId=other-app"),
      denied.res,
      gateway,
    );
    expect(denied.status()).toBe(403);
  });

  it("rejects missing tenant identity and malformed pagination or time filters", async () => {
    const ledger = {
      durability: "durable",
      listUsage: vi.fn(),
      getUsageSummary: vi.fn(),
    };
    const gateway = app(ledger);
    const missingTenant = response();
    await handleUsage(request("/v1/usage?limit=10"), missingTenant.res, gateway);
    expect(missingTenant.status()).toBe(400);

    const invalidLimit = response();
    await handleUsage(
      request("/v1/usage?organizationId=org-a&limit=not-a-number"),
      invalidLimit.res,
      gateway,
    );
    expect(invalidLimit.status()).toBe(400);

    const invalidTime = response();
    await handleUsage(
      request("/v1/usage?organizationId=org-a&from=not-a-date"),
      invalidTime.res,
      gateway,
    );
    expect(invalidTime.status()).toBe(400);

    const invertedRange = response();
    await handleUsage(
      request("/v1/usage?organizationId=org-a&from=2027-02-01&to=2027-01-01"),
      invertedRange.res,
      gateway,
    );
    expect(invertedRange.status()).toBe(400);
    expect(ledger.listUsage).not.toHaveBeenCalled();
  });

  it("returns aggregated reporting data", async () => {
    const summary = {
      requestCount: 2,
      totalCostUsd: 0.2,
      inputTokens: 100,
      outputTokens: 40,
      byProviderModel: [],
    };
    const ledger = {
      durability: "durable",
      listUsage: vi.fn(),
      getUsageSummary: vi.fn().mockResolvedValue(summary),
    };
    const gateway = app(ledger);
    const reply = response();
    await handleUsageSummary(
      request("/v1/usage/summary?organizationId=org-a&workspaceId=ws-a"),
      reply.res,
      gateway,
    );
    expect(reply.status()).toBe(200);
    expect(reply.body()).toEqual(summary);
    expect(ledger.getUsageSummary).toHaveBeenCalledWith({
      tenant: { organizationId: "org-a", workspaceId: "ws-a" },
      applicationId: undefined,
      providerId: undefined,
      modelId: undefined,
      from: undefined,
      to: undefined,
    });
  });
});
