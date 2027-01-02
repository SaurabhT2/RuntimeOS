import type { DurableBudgetLedger } from "@ai-gateway/budget-governance";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeAdapter } from "../../../src/testing/fixtures.js";
import {
  startTestDispatchServer,
  type TestDispatchServer,
} from "../../../src/testing/test-server.js";

let server: TestDispatchServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe("POST /v1/execute/pipeline", () => {
  it("executes a multi-step pipeline end-to-end, threading each step's output into the next", async () => {
    server = await startTestDispatchServer();
    const res = await fetch(`${server.baseUrl}/v1/execute/pipeline`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": "test-key-org-1" },
      body: JSON.stringify({
        id: "pipeline-1",
        tenant: { organizationId: "org-1" },
        steps: [
          { id: "extract", task: "knowledge_extraction", input: { text: "raw document" } },
          { id: "summarize", task: "summarization", inputFrom: "extract" },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.completed).toBe(true);
    expect(Object.keys(body.stepResults)).toEqual(["extract", "summarize"]);
    expect(body.stepResults.extract.output.text).toContain("response from");
    expect(body.stepResults.summarize.output.text).toContain("response from");
    expect(typeof body.totalCostUsd).toBe("number");
    expect(typeof body.totalLatencyMs).toBe("number");
  });

  it("returns 403 and does not start pipeline steps for an unauthorized body tenant", async () => {
    server = await startTestDispatchServer();
    const res = await fetch(`${server.baseUrl}/v1/execute/pipeline`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": "test-key-org-1" },
      body: JSON.stringify({
        id: "cross-tenant-pipeline",
        tenant: { organizationId: "org-2" },
        steps: [{ id: "s1", task: "summarization", input: { text: "must not execute" } }],
      }),
    });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error.code).toBe("FORBIDDEN");
  });

  it("returns a serialized GatewayError (not a raw exception) for a required step's failure", async () => {
    server = await startTestDispatchServer(
      {},
      {
        adapters: [
          {
            id: "groq",
            invoke: async () => {
              throw new Error("boom");
            },
            invokeStream: async function* () {},
            healthCheck: async () => ({
              providerId: "groq",
              healthy: true,
              lastCheckedAt: new Date().toISOString(),
              consecutiveFailures: 0,
            }),
            estimateCost: () => ({
              estimatedInputTokens: 1,
              estimatedOutputTokens: 1,
              estimatedCostUsd: 0,
            }),
          },
        ],
      },
    );
    const res = await fetch(`${server.baseUrl}/v1/execute/pipeline`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": "test-key-org-1" },
      body: JSON.stringify({
        id: "pipeline-1",
        tenant: { organizationId: "org-1" },
        steps: [{ id: "s1", task: "summarization", input: { text: "x" } }],
      }),
    });
    expect(res.status).toBe(200); // the pipeline endpoint itself succeeded; the step failed
    const body = await res.json();
    expect(body.completed).toBe(false);
    expect(body.stepResults.s1.code).toBeDefined();
  });

  it.each([
    ["workspace", { organizationId: "org-1", workspaceId: "workspace-ungranted" }],
    [
      "project",
      {
        organizationId: "org-1",
        workspaceId: "workspace-ungranted",
        projectId: "project-ungranted",
      },
    ],
    ["user", { organizationId: "org-1", userId: "user-ungranted" }],
  ])(
    "rejects an authenticated key's ungranted %s scope before pipeline execution",
    async (_scope, tenant) => {
      server = await startTestDispatchServer();
      const res = await fetch(`${server.baseUrl}/v1/execute/pipeline`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": "test-key-org-1" },
        body: JSON.stringify({
          id: "cross-scope-pipeline",
          tenant,
          steps: [{ id: "s1", task: "summarization", input: { text: "must not execute" } }],
        }),
      });
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
    },
  );

  it("returns 401 for a missing API key", async () => {
    server = await startTestDispatchServer();
    const res = await fetch(`${server.baseUrl}/v1/execute/pipeline`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: "pipeline-1",
        tenant: { organizationId: "org-1" },
        steps: [{ id: "s1", task: "summarization", input: { text: "x" } }],
      }),
    });
    expect(res.status).toBe(401);
  });

  it("returns 400 for malformed JSON", async () => {
    server = await startTestDispatchServer();
    const res = await fetch(`${server.baseUrl}/v1/execute/pipeline`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": "test-key-org-1" },
      body: "{not valid json",
    });
    expect(res.status).toBe(400);
  });

  it("returns 400 for a pipeline with no steps", async () => {
    server = await startTestDispatchServer();
    const res = await fetch(`${server.baseUrl}/v1/execute/pipeline`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": "test-key-org-1" },
      body: JSON.stringify({ id: "pipeline-1", tenant: { organizationId: "org-1" }, steps: [] }),
    });
    expect(res.status).toBe(400);
  });

  it("returns 400 for a step with neither input nor inputFrom", async () => {
    server = await startTestDispatchServer();
    const res = await fetch(`${server.baseUrl}/v1/execute/pipeline`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": "test-key-org-1" },
      body: JSON.stringify({
        id: "pipeline-1",
        tenant: { organizationId: "org-1" },
        steps: [{ id: "s1", task: "summarization" }],
      }),
    });
    expect(res.status).toBe(400);
  });

  it("returns 400 for an inputFrom referencing an unknown step", async () => {
    server = await startTestDispatchServer();
    const res = await fetch(`${server.baseUrl}/v1/execute/pipeline`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": "test-key-org-1" },
      body: JSON.stringify({
        id: "pipeline-1",
        tenant: { organizationId: "org-1" },
        steps: [{ id: "s1", task: "summarization", inputFrom: "does-not-exist" }],
      }),
    });
    expect(res.status).toBe(400);
  });

  it("rejects a pipeline exceeding the configured maxPipelineSteps", async () => {
    server = await startTestDispatchServer({ maxPipelineSteps: 1 });
    const res = await fetch(`${server.baseUrl}/v1/execute/pipeline`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": "test-key-org-1" },
      body: JSON.stringify({
        id: "pipeline-1",
        tenant: { organizationId: "org-1" },
        steps: [
          { id: "s1", task: "summarization", input: { text: "x" } },
          { id: "s2", task: "summarization", input: { text: "x" } },
        ],
      }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("INVALID_TASK");
  });

  it("does not affect /v1/execute — the single-request endpoint is unchanged", async () => {
    server = await startTestDispatchServer();
    const res = await fetch(`${server.baseUrl}/v1/execute`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": "test-key-org-1" },
      body: JSON.stringify({
        task: "summarization",
        input: { text: "hello" },
        tenant: { organizationId: "org-1" },
      }),
    });
    expect(res.status).toBe(200);
  });
});

describe("conditional pipeline execution over HTTP", () => {
  it("serializes a conditionally skipped step without treating it as a failure", async () => {
    server = await startTestDispatchServer();
    const res = await fetch(`${server.baseUrl}/v1/execute/pipeline`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": "test-key-org-1",
      },
      body: JSON.stringify({
        id: "conditional-pipeline",
        tenant: { organizationId: "org-1" },
        steps: [
          { id: "classify", task: "summarization", input: { text: "classify" } },
          {
            id: "approved-only",
            task: "entity_extraction",
            input: { text: "must not execute" },
            when: {
              sourceStepId: "classify",
              path: ["output", "text"],
              operator: "contains",
              value: "this-text-does-not-occur",
            },
          },
          { id: "finish", task: "json_generation", input: { text: "finish" } },
        ],
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.completed).toBe(true);
    expect(body.stepResults["approved-only"]).toMatchObject({
      status: "skipped",
      reason: "condition_not_met",
      sourceStepId: "classify",
    });
    expect(body.stepResults.finish.output.text).toContain("response from");
  });
});

describe("pipeline inputFrom failure semantics over HTTP", () => {
  it("serializes an unavailable optional inputFrom source and continues", async () => {
    server = await startTestDispatchServer();
    const res = await fetch(`${server.baseUrl}/v1/execute/pipeline`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": "test-key-org-1",
      },
      body: JSON.stringify({
        id: "input-from-skipped-pipeline",
        tenant: { organizationId: "org-1" },
        steps: [
          { id: "classify", task: "summarization", input: { text: "classify" } },
          {
            id: "conditional",
            task: "entity_extraction",
            input: { text: "must be skipped" },
            when: {
              sourceStepId: "classify",
              path: ["output", "text"],
              operator: "equals",
              value: "never returned",
            },
          },
          {
            id: "requires-skipped-output",
            task: "entity_extraction",
            inputFrom: "conditional",
            required: false,
          },
          { id: "fallback", task: "json_generation", input: { text: "fallback" } },
        ],
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.completed).toBe(true);
    expect(body.stepResults.conditional).toMatchObject({
      status: "skipped",
      reason: "condition_not_met",
    });
    expect(body.stepResults["requires-skipped-output"]).toMatchObject({
      code: "INVALID_TASK",
    });
    expect(body.stepResults.fallback.output.text).toContain("response from");
  });
});

describe("per-step budget enforcement in pipelines", () => {
  it("records each successful step and blocks the next step against cumulative tenant spend", async () => {
    const spends: Array<{
      organizationId: string;
      workspaceId?: string;
      providerId: string;
      costUsd: number;
    }> = [];
    const durableBudgetLedger: DurableBudgetLedger = {
      durability: "durable",
      recordSpend: vi.fn(async (tenant, providerId, costUsd) => {
        spends.push({
          organizationId: tenant.organizationId,
          workspaceId: tenant.workspaceId,
          providerId,
          costUsd,
        });
      }),
      getSpend: vi.fn(async (tenant, _window, providerId) =>
        spends
          .filter(
            (record) =>
              record.organizationId === tenant.organizationId &&
              record.workspaceId === tenant.workspaceId &&
              (providerId === undefined || record.providerId === providerId),
          )
          .reduce((total, record) => total + record.costUsd, 0),
      ),
      listUsage: vi.fn(async () => ({ items: [], total: spends.length })),
      getUsageSummary: vi.fn(async () => ({
        requestCount: spends.length,
        totalCostUsd: spends.reduce((total, record) => total + record.costUsd, 0),
        inputTokens: 0,
        outputTokens: 0,
        byProviderModel: [],
      })),
    };

    server = await startTestDispatchServer(
      {
        enableStrategyLayer: true,
        budgetEnforcementMode: "enforcing",
        budgetPolicies: [
          {
            tenant: { organizationId: "org-1", workspaceId: "ws-1" },
            dailyBudgetUsd: 0.001,
            thresholds: [{ atPercentOfBudget: 100, action: "block" }],
          },
        ],
      },
      {
        adapters: [
          fakeAdapter({ id: "groq", costUsd: 0.00095 }),
          fakeAdapter({ id: "nvidia-nim", costUsd: 0.00095 }),
        ],
        durableBudgetLedger,
      },
    );

    const res = await fetch(`${server.baseUrl}/v1/execute/pipeline`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": "test-key-org-1",
      },
      body: JSON.stringify({
        id: "budgeted-pipeline",
        tenant: { organizationId: "org-1" },
        steps: [
          { id: "first", task: "summarization", input: { text: "x" } },
          { id: "second", task: "entity_extraction", input: { text: "x" } },
        ],
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(server.app.budgetEnforcer).toBeDefined();
    expect(body.completed).toBe(false);
    expect(body.stepResults.first.output).toBeDefined();
    expect(body.stepResults.second.code).toBe("BUDGET_EXCEEDED");
    expect(durableBudgetLedger.getSpend).toHaveBeenCalledTimes(4);
    expect(durableBudgetLedger.recordSpend).toHaveBeenCalledTimes(1);
    expect(spends).toHaveLength(1);
  });
});
