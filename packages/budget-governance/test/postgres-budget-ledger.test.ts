import { describe, expect, it, vi } from "vitest";
import { PostgresBudgetLedger } from "../src/postgres-budget-ledger.js";

const tenant = {
  organizationId: "org-a",
  workspaceId: "ws-a",
  projectId: "project-a",
  userId: "user-a",
};

describe("PostgresBudgetLedger", () => {
  it("requires an idempotency key and full attribution for durable writes", async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [] }) };
    const ledger = new PostgresBudgetLedger(db);
    await expect(ledger.recordSpend(tenant, "groq", 1)).rejects.toThrow(
      "Durable budget writes require requestId, applicationId, and modelId.",
    );
    expect(db.query).not.toHaveBeenCalled();
  });

  it("inserts an attributed usage event idempotently", async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [], rowCount: 1 }) };
    const ledger = new PostgresBudgetLedger(db);
    await ledger.recordSpend(tenant, "groq", 0.012, {
      requestId: "req-1",
      applicationId: "app-1",
      modelId: "llama-3.3-70b",
      correlationId: "corr-1",
      inputTokens: 120,
      outputTokens: 45,
    });
    const [sql, values] = db.query.mock.calls[0]!;
    expect(sql).toContain("ON CONFLICT");
    expect(sql).toContain("DO NOTHING");
    expect(values).toEqual([
      "org-a",
      "ws-a",
      "project-a",
      "user-a",
      "app-1",
      "req-1",
      "corr-1",
      "groq",
      "llama-3.3-70b",
      0.012,
      120,
      45,
      null,
    ]);
  });

  it("rejects invalid providers and costs before reaching PostgreSQL", async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [] }) };
    const ledger = new PostgresBudgetLedger(db);
    const metadata = { requestId: "req-2", applicationId: "app-1", modelId: "model-1" };
    await expect(ledger.recordSpend(tenant, "", 1, metadata)).rejects.toThrow(
      "Budget usage provider and non-negative finite cost are required.",
    );
    await expect(ledger.recordSpend(tenant, "groq", -1, metadata)).rejects.toThrow(
      "Budget usage provider and non-negative finite cost are required.",
    );
    await expect(
      ledger.recordSpend(tenant, "groq", Number.POSITIVE_INFINITY, metadata),
    ).rejects.toThrow("Budget usage provider and non-negative finite cost are required.");
    expect(db.query).not.toHaveBeenCalled();
  });

  it("defaults optional durable metadata and reads daily/monthly spend", async () => {
    const db = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ total: "2.5" }] })
        .mockResolvedValueOnce({ rows: [] }),
    };
    const ledger = new PostgresBudgetLedger(db);
    await ledger.recordSpend(tenant, "groq", 0, {
      requestId: "req-3",
      applicationId: "app-1",
      modelId: "model-1",
    });
    expect(db.query.mock.calls[0]?.[1]).toEqual([
      "org-a",
      "ws-a",
      "project-a",
      "user-a",
      "app-1",
      "req-3",
      null,
      "groq",
      "model-1",
      0,
      0,
      0,
      null,
    ]);
    await expect(ledger.getSpend(tenant, "day", "groq")).resolves.toBe(2.5);
    await expect(ledger.getSpend(tenant, "month")).resolves.toBe(0);
    expect(db.query.mock.calls[1]?.[1]).toEqual(["org-a", "ws-a", "groq", "day"]);
    expect(db.query.mock.calls[2]?.[1]).toEqual(["org-a", "ws-a", null, "month"]);
  });

  it("lists usage with tenant filters and stable pagination", async () => {
    const db = {
      query: vi
        .fn()
        .mockResolvedValueOnce({
          rows: [
            {
              organization_id: "org-a",
              workspace_id: "ws-a",
              project_id: "project-a",
              user_id: "user-a",
              application_id: "app-1",
              request_id: "req-1",
              correlation_id: "corr-1",
              provider_id: "groq",
              model_id: "llama-3.3-70b",
              cost_usd: "0.012",
              input_tokens: 120,
              output_tokens: 45,
              recorded_at: "2027-01-02T00:00:00.000Z",
            },
          ],
        })
        .mockResolvedValueOnce({ rows: [{ total: "21" }] }),
    };
    const ledger = new PostgresBudgetLedger(db);
    const page = await ledger.listUsage({
      tenant,
      applicationId: "app-1",
      from: "2027-01-01T00:00:00.000Z",
      limit: 10,
      offset: 20,
    });
    expect(page.total).toBe(21);
    expect(page.items[0]).toMatchObject({
      requestId: "req-1",
      applicationId: "app-1",
      providerId: "groq",
      modelId: "llama-3.3-70b",
      costUsd: 0.012,
      inputTokens: 120,
      outputTokens: 45,
    });
    expect(db.query).toHaveBeenCalledTimes(2);
    expect(db.query.mock.calls[0]?.[0]).toContain("ORDER BY recorded_at DESC");
    expect(db.query.mock.calls[0]?.[0]).toContain("user_id IS NOT DISTINCT FROM $4");
    expect(db.query.mock.calls[0]?.[1]).toContain("user-a");
  });

  it("normalizes nullable database fields and empty result totals", async () => {
    const db = {
      query: vi
        .fn()
        .mockResolvedValueOnce({
          rows: [
            {
              organization_id: "org-a",
              workspace_id: null,
              project_id: null,
              user_id: null,
              application_id: "app-1",
              request_id: "req-null",
              correlation_id: null,
              provider_id: "groq",
              model_id: "model-1",
              cost_usd: "0",
              input_tokens: null,
              output_tokens: null,
              recorded_at: "2027-01-02T00:00:00.000Z",
            },
          ],
        })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] }),
    };
    const ledger = new PostgresBudgetLedger(db);
    const page = await ledger.listUsage({ tenant, limit: 1, offset: 0 });
    expect(page.total).toBe(0);
    expect(page.items[0]).toMatchObject({
      requestId: "req-null",
      costUsd: 0,
      inputTokens: 0,
      outputTokens: 0,
      recordedAt: "2027-01-02T00:00:00.000Z",
    });
    expect(page.items[0]?.workspaceId).toBeUndefined();
    expect(page.items[0]?.projectId).toBeUndefined();
    expect(page.items[0]?.userId).toBeUndefined();
    expect(page.items[0]?.correlationId).toBeUndefined();
    await expect(ledger.getUsageSummary({ tenant })).resolves.toEqual({
      requestCount: 0,
      totalCostUsd: 0,
      inputTokens: 0,
      outputTokens: 0,
      byProviderModel: [],
    });
  });

  it("aggregates spend and token usage by provider/model", async () => {
    const db = {
      query: vi.fn().mockResolvedValue({
        rows: [
          {
            provider_id: "groq",
            model_id: "llama-3.3-70b",
            request_count: "3",
            total_cost_usd: "0.25",
            input_tokens: "900",
            output_tokens: "200",
          },
        ],
      }),
    };
    const ledger = new PostgresBudgetLedger(db);
    await expect(ledger.getUsageSummary({ tenant })).resolves.toEqual({
      requestCount: 3,
      totalCostUsd: 0.25,
      inputTokens: 900,
      outputTokens: 200,
      byProviderModel: [
        {
          providerId: "groq",
          modelId: "llama-3.3-70b",
          requestCount: 3,
          totalCostUsd: 0.25,
          inputTokens: 900,
          outputTokens: 200,
        },
      ],
    });
  });
});
