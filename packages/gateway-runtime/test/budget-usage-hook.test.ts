import { describe, expect, it, vi } from "vitest";
import { bootstrap } from "../src/bootstrap.js";
import { fakeAdapter, TEST_MODEL_SEED, testRuntimeConfig } from "../src/testing/fixtures.js";

process.env.TEST_GROQ_PLATFORM_API_KEY ??= "test-platform-key-groq";
process.env.TEST_NIM_PLATFORM_API_KEY ??= "test-platform-key-nim";

const APPLICATION_AUTH = {
  principalId: "app-1",
  principalType: "application" as const,
  keyId: "app-key-1",
  tenant: { organizationId: "org-1", applicationId: "app-1" },
  authorizedActions: ["inference.execute", "credential.resolve"],
};

const USER_AUTH = {
  principalId: "user-principal-1",
  principalType: "user" as const,
  keyId: "user-key-1",
  tenant: { organizationId: "org-1", userId: "user-principal-1" },
  authorizedActions: ["inference.execute"],
};

const ORGANIZATION_AUTH = {
  principalId: "org-app-1",
  principalType: "application" as const,
  keyId: "org-app-key",
  tenant: { organizationId: "org-1" },
  authorizedActions: ["inference.execute", "credential.resolve"],
};

describe("durable usage accounting hook", () => {
  it("records successful execution usage even when Strategy Layer is disabled", async () => {
    const recordSpend = vi.fn().mockResolvedValue(undefined);
    const durableBudgetLedger = {
      durability: "durable" as const,
      recordSpend,
      getSpend: vi.fn().mockResolvedValue(0),
      listUsage: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      getUsageSummary: vi.fn().mockResolvedValue({
        requestCount: 0,
        totalCostUsd: 0,
        inputTokens: 0,
        outputTokens: 0,
        byProviderModel: [],
      }),
    };
    const app = await bootstrap(testRuntimeConfig({ enableStrategyLayer: false }), {
      adapters: [fakeAdapter({ id: "groq" })],
      modelRegistrySeed: TEST_MODEL_SEED,
      durableBudgetLedger,
    });
    const firstTenant = { organizationId: "org-1", applicationId: "app-1" };
    const first = await app.orchestrator.execute(
      {
        task: "summarization",
        input: { text: "account for this request" },
        tenant: firstTenant,
        requestId: "r24-request-1",
      },
      APPLICATION_AUTH,
    );
    expect(app.strategyLayer).toBeUndefined();
    expect(recordSpend).toHaveBeenCalledWith(
      firstTenant,
      first.execution.providerId,
      first.usage.estimatedCostUsd,
      expect.objectContaining({
        requestId: "r24-request-1",
        applicationId: "app-1",
        modelId: first.selection?.selectedModelId ?? first.execution.modelClass,
        inputTokens: first.usage.inputTokens,
        outputTokens: first.usage.outputTokens,
      }),
    );

    const fallbacks = [
      {
        tenant: { organizationId: "org-1", projectId: "project-1", userId: "user-principal-1" },
        applicationId: "project-1",
      },
      {
        tenant: { organizationId: "org-1", userId: "user-principal-1" },
        applicationId: "user:user-principal-1",
      },
      { tenant: { organizationId: "org-1" }, applicationId: "org:org-1", organization: true },
    ];
    for (const item of fallbacks) {
      const response = await app.orchestrator.execute(
        {
          task: "summarization",
          input: { text: "account for this request" },
          tenant: item.tenant,
        },
        item.organization ? ORGANIZATION_AUTH : { ...USER_AUTH, tenant: item.tenant },
      );
      expect(recordSpend).toHaveBeenLastCalledWith(
        item.tenant,
        response.execution.providerId,
        response.usage.estimatedCostUsd,
        expect.objectContaining({
          requestId: response.requestId,
          applicationId: item.applicationId,
        }),
      );
    }
  });

  it("fails closed when PostgreSQL identity storage has no durable store injection", async () => {
    const config = testRuntimeConfig();
    config.identityStore = { storage: "postgres" } as typeof config.identityStore;
    await expect(bootstrap(config)).rejects.toThrow(
      "PostgreSQL identity storage is configured, but the hosting composition root did not inject a durable identity store.",
    );
  });
});
