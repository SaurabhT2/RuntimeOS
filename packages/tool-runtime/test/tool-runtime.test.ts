import { describe, expect, it, vi } from "vitest";
import { InMemoryToolRegistry, ToolInvocationRuntime, type ToolAuditEvent } from "../src/index.js";

const principal = {
  tenantId: "org-1",
  workspaceId: "ws-1",
  principalId: "p-1",
  principalType: "application" as const,
  agentId: "research",
  agentVersion: "1.0.0",
  taskId: "task-1",
  runId: "run-1",
  traceId: "trace-1",
  correlationId: "corr-1",
};

const makeTool = (execute = vi.fn(async () => ({ results: ["result"] }))) => ({
  id: "web.search",
  version: "1.0.0",
  capability: "web.search",
  timeoutMs: 100,
  inputSchema: {
    type: "object" as const,
    properties: { query: { type: "string" as const, minLength: 1, maxLength: 100 } },
    required: ["query"],
    additionalProperties: false,
  },
  outputSchema: {
    type: "object" as const,
    properties: { results: { type: "array" as const, items: { type: "string" as const } } },
    required: ["results"],
    additionalProperties: false,
  },
  execute,
});

function setup(allowed = true) {
  const execute = vi.fn(async () => ({ results: ["result"] }));
  const registry = new InMemoryToolRegistry();
  registry.register(makeTool(execute));
  const audit = { append: vi.fn(async (_event: ToolAuditEvent) => undefined) };
  const authorize = vi.fn(async () => ({ allowed, policyVersion: "policy-v1" }));
  return { runtime: new ToolInvocationRuntime({ registry, authorize, audit }), audit, authorize, execute };
}

describe("ToolInvocationRuntime", () => {
  it("authorizes each call, validates input/output and emits redacted audit events", async () => {
    const { runtime, audit, authorize } = setup();
    await expect(runtime.invoke({
      toolId: "web.search", toolVersion: "1.0.0", arguments: { query: "secret query" },
      principal, idempotencyKey: "one",
    })).resolves.toEqual({ results: ["result"] });
    expect(authorize).toHaveBeenCalledOnce();
    expect(audit.append).toHaveBeenCalledTimes(2);
    expect(audit.append.mock.calls.map((call) => call[0].outcome)).toEqual(["authorized", "succeeded"]);
    expect(JSON.stringify(audit.append.mock.calls)).not.toContain("secret query");
  });

  it("denies by default and audits denial without executing", async () => {
    const { runtime, audit, execute } = setup(false);
    await expect(runtime.invoke({
      toolId: "web.search", toolVersion: "1.0.0", arguments: { query: "x" },
      principal, idempotencyKey: "one",
    })).rejects.toMatchObject({ code: "TOOL_ACCESS_DENIED" });
    expect(execute).not.toHaveBeenCalled();
    expect(audit.append.mock.calls[0]?.[0].outcome).toBe("denied");
  });

  it("rejects malformed arguments before authorization", async () => {
    const { runtime, authorize } = setup();
    await expect(runtime.invoke({
      toolId: "web.search", toolVersion: "1.0.0", arguments: { query: 42 },
      principal, idempotencyKey: "one",
    })).rejects.toMatchObject({ code: "TOOL_SCHEMA_VALIDATION_FAILED" });
    expect(authorize).not.toHaveBeenCalled();
  });

  it("rejects unavailable versions and replayed keys", async () => {
    const { runtime } = setup();
    await expect(runtime.invoke({
      toolId: "web.search", toolVersion: "2.0.0", arguments: { query: "x" },
      principal, idempotencyKey: "one",
    })).rejects.toMatchObject({ code: "TOOL_VERSION_UNAVAILABLE" });
    await runtime.invoke({
      toolId: "web.search", toolVersion: "1.0.0", arguments: { query: "x" },
      principal, idempotencyKey: "one",
    });
    await expect(runtime.invoke({
      toolId: "web.search", toolVersion: "1.0.0", arguments: { query: "x" },
      principal, idempotencyKey: "one",
    })).rejects.toMatchObject({ code: "TOOL_INVOCATION_REPLAYED" });
  });

  it("rejects invalid output and records failure", async () => {
    const registry = new InMemoryToolRegistry();
    registry.register(makeTool(async () => ({ bad: true })));
    const audit = { append: vi.fn(async () => undefined) };
    const runtime = new ToolInvocationRuntime({
      registry,
      authorize: async () => ({ allowed: true, policyVersion: "v1" }),
      audit,
    });
    await expect(runtime.invoke({
      toolId: "web.search", toolVersion: "1.0.0", arguments: { query: "x" },
      principal, idempotencyKey: "one",
    })).rejects.toMatchObject({ code: "TOOL_SCHEMA_VALIDATION_FAILED" });
    expect(audit.append.mock.calls.at(-1)?.[0].outcome).toBe("failed");
  });

  it("fails closed when audit cannot be written", async () => {
    const execute = vi.fn(async () => ({ results: [] }));
    const registry = new InMemoryToolRegistry();
    registry.register(makeTool(execute));
    const runtime = new ToolInvocationRuntime({
      registry,
      authorize: async () => ({ allowed: true, policyVersion: "v1" }),
      audit: { append: async () => { throw new Error("audit unavailable"); } },
    });
    await expect(runtime.invoke({
      toolId: "web.search", toolVersion: "1.0.0", arguments: { query: "x" },
      principal, idempotencyKey: "one",
    })).rejects.toThrow("audit unavailable");
    expect(execute).not.toHaveBeenCalled();
  });
});
