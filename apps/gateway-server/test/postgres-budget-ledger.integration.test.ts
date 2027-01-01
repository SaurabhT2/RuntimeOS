import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { PostgresBudgetLedger } from "@ai-gateway/gateway-runtime";

const connectionString = process.env.DATABASE_URL;
const pool = connectionString ? new Pool({ connectionString, max: 2 }) : undefined;

describe.skipIf(!pool)("PostgresBudgetLedger integration", () => {
  const organizationId = `r24-test-${randomUUID()}`;
  const tenant = {
    organizationId,
    workspaceId: "workspace-a",
    projectId: "project-a",
    userId: "user-a",
  };

  afterAll(async () => {
    await pool!.query("DELETE FROM runtimeos_budget_usage WHERE organization_id = $1", [
      organizationId,
    ]);
    await pool!.end();
  });

  it("persists attributed usage across instances and deduplicates retries", async () => {
    const db = {
      query: async <Row = Record<string, unknown>>(text: string, values?: readonly unknown[]) => {
        const result = await pool!.query(text, values ? [...values] : []);
        return { rows: result.rows as Row[], rowCount: result.rowCount };
      },
    };
    const firstProcess = new PostgresBudgetLedger(db);
    const requestId = randomUUID();
    await firstProcess.recordSpend(tenant, "groq", 0.125, {
      requestId,
      applicationId: "app-a",
      modelId: "llama-3.3-70b",
      correlationId: "corr-a",
      inputTokens: 500,
      outputTokens: 125,
    });
    await firstProcess.recordSpend(tenant, "groq", 99, {
      requestId,
      applicationId: "app-a",
      modelId: "llama-3.3-70b",
      inputTokens: 500,
      outputTokens: 125,
    });

    // A new store instance observes the first write; the retry did not double count.
    const restartedProcess = new PostgresBudgetLedger(db);
    expect(await restartedProcess.getSpend(tenant, "day")).toBeCloseTo(0.125, 8);
    const page = await restartedProcess.listUsage({
      tenant,
      applicationId: "app-a",
      limit: 10,
      offset: 0,
    });
    expect(page.total).toBe(1);
    expect(page.items[0]).toMatchObject({
      requestId,
      applicationId: "app-a",
      providerId: "groq",
      modelId: "llama-3.3-70b",
      costUsd: 0.125,
      inputTokens: 500,
      outputTokens: 125,
    });
    const summary = await restartedProcess.getUsageSummary({ tenant, applicationId: "app-a" });
    expect(summary.requestCount).toBe(1);
    expect(summary.totalCostUsd).toBeCloseTo(0.125, 8);
  });
});
