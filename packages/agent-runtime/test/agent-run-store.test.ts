import { describe, expect, it } from "vitest";
import type { ExecutionPlan } from "@ai-gateway/agent-orchestration";
import {
  AgentRunStoreError,
  InMemoryAgentRunStore,
  PostgresAgentRunStore,
  type AgentRunCheckpoint,
  type AgentRunSqlExecutor,
} from "../src/index.js";

const plan: ExecutionPlan = {
  id: "plan-1", version: "1.0.0", tenantId: "org-1", workspaceId: "ws-1",
  requestedBy: "principal-1", objective: "test", createdAt: "2027-01-02T00:00:00.000Z",
  limits: { maxTasks: 1, maxParallelTasks: 1, maxDependencyDepth: 1, maxTotalCostUsd: 1, maxTaskTimeoutMs: 1000, maxPlanDurationMs: 5000 },
  tasks: [],
};

const checkpoint: AgentRunCheckpoint = {
  schemaVersion: 1, revision: 0, runId: "run-1", idempotencyKey: "request-1",
  tenantId: "org-1", workspaceId: "ws-1", principalId: "principal-1",
  plan, trace: { traceId: "trace-1", correlationId: "corr-1" },
  status: "running", startedAt: "2027-01-02T00:00:00.000Z", updatedAt: "2027-01-02T00:00:00.000Z",
  tasks: {}, results: {}, totalCostUsd: 0, totalInputTokens: 0, totalOutputTokens: 0,
};

describe("InMemoryAgentRunStore", () => {
  it("creates, scopes, and compare-and-swap updates checkpoints", async () => {
    const store = new InMemoryAgentRunStore();
    expect((await store.create(checkpoint)).created).toBe(true);
    expect(await store.get("run-1", { tenantId: "other", workspaceId: "ws-1", principalId: "principal-1" })).toBeNull();
    const saved = await store.save({ ...checkpoint, revision: 1, updatedAt: "2027-01-02T00:01:00.000Z" }, 0);
    expect(saved.revision).toBe(1);
    await expect(store.save({ ...checkpoint, revision: 1 }, 0)).rejects.toMatchObject({ code: "RUN_CHECKPOINT_CONFLICT" });
  });

  it("returns the existing run for a repeated scoped idempotency key", async () => {
    const store = new InMemoryAgentRunStore();
    await store.create(checkpoint);
    const repeated = await store.create({ ...checkpoint, runId: "run-2" });
    expect(repeated.created).toBe(false);
    expect(repeated.checkpoint.runId).toBe("run-1");
  });
});

describe("PostgresAgentRunStore", () => {
  it("uses scoped SQL and optimistic revision updates", async () => {
    const calls: Array<{ text: string; values: readonly unknown[] }> = [];
    let current: AgentRunCheckpoint | undefined;
    const db: AgentRunSqlExecutor = {
      async query<Row>(text: string, values: readonly unknown[] = []) {
        calls.push({ text, values });
        if (text.includes("INSERT INTO runtimeos_agent_runs")) {
          current = checkpoint;
          return { rows: [{ checkpoint: current } as Row], rowCount: 1 };
        }
        if (text.includes("UPDATE runtimeos_agent_runs")) {
          current = JSON.parse(String(values[7])) as AgentRunCheckpoint;
          return { rows: [], rowCount: 1 };
        }
        if (text.includes("SELECT checkpoint FROM runtimeos_agent_runs")) {
          return { rows: (current ? [{ checkpoint: current } as Row] : []), rowCount: current ? 1 : 0 };
        }
        throw new Error("Unexpected SQL");
      },
    };
    const store = new PostgresAgentRunStore(db);
    expect((await store.create(checkpoint)).created).toBe(true);
    expect((await store.get("run-1", { tenantId: "org-1", workspaceId: "ws-1", principalId: "principal-1" }))?.runId).toBe("run-1");
    await store.save({ ...checkpoint, revision: 1 }, 0);
    expect(calls.some((call) => call.text.includes("principal_id=$4"))).toBe(true);
    expect(calls.some((call) => call.text.includes("revision=$5"))).toBe(true);
  });

  it("fails closed when a compare-and-swap update affects no row", async () => {
    const db: AgentRunSqlExecutor = {
      async query<_Row>() { return { rows: [], rowCount: 0 }; },
    };
    const store = new PostgresAgentRunStore(db);
    await expect(store.save({ ...checkpoint, revision: 1 }, 0))
      .rejects.toBeInstanceOf(AgentRunStoreError);
  });
});
