import { describe, expect, it, vi } from "vitest";
import { InMemoryAgentRegistry } from "@ai-gateway/agent-registry";
import type { AgentManifest } from "@ai-gateway/agent-registry";
import type { AgentTask, AgentTaskEnvelope, AgentTaskResult, ExecutionPlan } from "@ai-gateway/agent-orchestration";
import type { PolicyAuthorizationContext } from "@ai-gateway/policy-engine";
import { AgentExecutionRuntime, StaticAgentTaskAuthorizer, type AgentTaskExecutionContext } from "../src/index.js";
import { InMemoryToolRegistry, ToolInvocationRuntime } from "@ai-gateway/tool-runtime";
import { InMemoryAgentRunStore, type AgentRunCheckpoint } from "../src/index.js";

const manifest: AgentManifest = {
  id: "research",
  version: "1.0.0",
  displayName: "Research",
  description: "Research agent",
  purpose: "Research bounded tasks",
  domains: ["research"],
  capabilities: ["market-research"],
  invocationTriggers: ["research"],
  input: { requiredFields: ["objective"], optionalFields: [], contextKeys: ["market-evidence"] },
  output: { kind: "research-brief", requiredSections: ["findings"], evidenceRules: ["cite sources"] },
  toolCapabilities: ["web.search", "data.read"],
  autonomy: { autonomousActions: ["research"], approvalRequiredActions: ["publish"], prohibitedActions: ["delete"] },
  evaluation: { qualityCriteria: ["accurate"], acceptanceChecks: ["evidence"] },
};

const task = (id: string, dependencies: readonly string[] = [], required = true): AgentTask => ({
  id, agentId: "research", agentVersion: "1.0.0", objective: "Research " + id,
  successCriteria: ["Evidence-backed result"], constraints: [], dependencies, required,
  contextRefs: [], evidenceRefs: [], requiredCapabilities: ["web.search"],
  budget: { maxCostUsd: 1, maxInputTokens: 1000, maxOutputTokens: 500, timeoutMs: 1000, estimatedCostUsd: 0.1 },
});

const plan = (tasks: readonly AgentTask[]): ExecutionPlan => ({
  id: "plan-1", version: "1.0.0", tenantId: "org-1", workspaceId: "ws-1",
  requestedBy: "principal-1", objective: "Research plan", createdAt: "2027-01-02T00:00:00.000Z",
  limits: { maxTasks: 8, maxParallelTasks: 2, maxDependencyDepth: 4, maxTotalCostUsd: 4, maxTaskTimeoutMs: 1000, maxPlanDurationMs: 5000 },
  tasks,
});

const principal: PolicyAuthorizationContext = {
  principalId: "principal-1", principalType: "application", keyId: "key-1",
  tenant: { organizationId: "org-1", workspaceId: "ws-1" },
  authorizedActions: ["inference.execute", "credential.resolve"],
};

const result = (envelope: { taskId: string; agentId: string; agentVersion: string }): AgentTaskResult => ({
  taskId: envelope.taskId, agentId: envelope.agentId, agentVersion: envelope.agentVersion,
  state: "succeeded", summary: "Completed " + envelope.taskId, outputRef: "opaque:" + envelope.taskId,
  evidenceRefs: [], assumptions: [], unknowns: [], proposedActions: [],
  estimatedCostUsd: 0.2, inputTokens: 10, outputTokens: 20, latencyMs: 5, warnings: [],
});

function runtime(execute = vi.fn(async (envelope: AgentTaskEnvelope) => result(envelope)), authorize = vi.fn(async ({ task: current }: { task: AgentTask }) => ({
  authorizedCapabilities: [...current.requiredCapabilities], policyVersion: "policy-v1",
}))) {
  const registry = new InMemoryAgentRegistry();
  registry.register(manifest);
  return { runtime: new AgentExecutionRuntime({ registry, execute, authorize, generateRunId: () => "run-1" }), execute, authorize };
}

describe("AgentExecutionRuntime", () => {
  it("dispatches tasks through the authorizer and executor with trace and direct dependency references", async () => {
    const { runtime: subject, execute, authorize } = runtime();
    const value = await subject.run(plan([task("a"), task("b", ["a"])]), principal,
      { traceId: "trace-1", correlationId: "corr-1" });
    expect(value.status).toBe("completed");
    expect(value.tasks.a?.state).toBe("succeeded");
    expect(execute).toHaveBeenCalledTimes(2);
    expect(authorize).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[1]?.[0].dependencyOutputs).toEqual([{ taskId: "a", outputRef: "runtimeos:run-1:a" }]);
    expect(execute.mock.calls[0]?.[0].trace).toEqual({ traceId: "trace-1", correlationId: "corr-1" });
    expect(execute.mock.calls[0]?.[0].authorizationPolicyVersion).toBe("policy-v1");
    expect(Object.isFrozen(value)).toBe(true);
  });


  it("binds tool invocation to the authenticated agent task context", async () => {
    const tools = new InMemoryToolRegistry();
    const toolExecute = vi.fn(async () => ({ value: "approved" }));
    tools.register({
      id: "test.lookup",
      version: "1.0.0",
      capability: "test.lookup",
      timeoutMs: 500,
      inputSchema: { type: "object", additionalProperties: false },
      outputSchema: { type: "object", required: ["value"], properties: { value: { type: "string" } }, additionalProperties: false },
      execute: toolExecute,
    });
    const toolRuntime = new ToolInvocationRuntime({
      registry: tools,
      authorize: async ({ principal: caller }) => ({
        allowed: caller.tenantId === "org-1" && caller.principalId === "principal-1" &&
          caller.agentId === "research" && caller.taskId === "a",
        policyVersion: "tool-policy-v1",
      }),
      audit: { append: async () => undefined },
    });
    const agents = new InMemoryAgentRegistry();
    agents.register(manifest);
    let invocationResult: unknown;
    const subject = new AgentExecutionRuntime({
      registry: agents,
      authorize: async ({ task: current }) => ({
        authorizedCapabilities: [...current.requiredCapabilities],
        policyVersion: "agent-policy-v1",
      }),
      toolRuntime,
      execute: async (envelope, _signal, context) => {
        invocationResult = await context.invokeTool({
          toolId: "test.lookup",
          toolVersion: "1.0.0",
          arguments: {},
          idempotencyKey: "lookup-1",
        });
        return result(envelope);
      },
    });
    const value = await subject.run(plan([task("a")]), principal, { traceId: "trace-1", correlationId: "corr-1" });
    expect(value.status).toBe("completed");
    expect(invocationResult).toEqual({ value: "approved" });
    expect(toolExecute).toHaveBeenCalledOnce();
  });

  it("rejects tenant, workspace and requester mismatches before authorization", async () => {
    const { runtime: subject, authorize } = runtime();
    await expect(subject.run({ ...plan([task("a")]), tenantId: "other" }, principal,
      { traceId: "t", correlationId: "c" })).rejects.toMatchObject({ code: "TENANT_SCOPE_MISMATCH" });
    await expect(subject.run({ ...plan([task("a")]), workspaceId: "other" }, principal,
      { traceId: "t", correlationId: "c" })).rejects.toMatchObject({ code: "WORKSPACE_SCOPE_MISMATCH" });
    await expect(subject.run({ ...plan([task("a")]), requestedBy: "other" }, principal,
      { traceId: "t", correlationId: "c" })).rejects.toMatchObject({ code: "PRINCIPAL_SCOPE_MISMATCH" });
    expect(authorize).not.toHaveBeenCalled();
  });

  it("revalidates exact active agent versions before dispatch", async () => {
    const { runtime: subject, authorize } = runtime();
    await expect(subject.run(plan([{ ...task("a"), agentVersion: "2.0.0" }]), principal,
      { traceId: "t", correlationId: "c" })).rejects.toMatchObject({ code: "AGENT_VERSION_UNAVAILABLE" });
    expect(authorize).not.toHaveBeenCalled();
  });

  it("rejects capabilities not declared by the agent manifest", async () => {
    const { runtime: subject, authorize } = runtime();
    await expect(subject.run(plan([{ ...task("a"), requiredCapabilities: ["shell.exec"] }]), principal,
      { traceId: "t", correlationId: "c" })).rejects.toMatchObject({ code: "CAPABILITY_NOT_DECLARED" });
    expect(authorize).not.toHaveBeenCalled();
  });

  it("fails closed when the Control Plane does not authorize the exact requested set", async () => {
    const { runtime: subject, execute } = runtime(undefined, vi.fn(async () => ({
      authorizedCapabilities: [], policyVersion: "policy-v1",
    })));
    const value = await subject.run(plan([task("a")]), principal, { traceId: "t", correlationId: "c" });
    expect(value.status).toBe("failed");
    expect(value.tasks.a?.errorCode).toBe("CAPABILITY_AUTHORIZATION_DENIED");
    expect(execute).not.toHaveBeenCalled();
  });

  it("enforces maximum concurrent dispatches", async () => {
    let active = 0;
    let maximum = 0;
    const execute = vi.fn(async (envelope: AgentTaskEnvelope) => {
      active += 1;
      maximum = Math.max(maximum, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      return result(envelope);
    });
    const { runtime: subject } = runtime(execute);
    const value = await subject.run(plan([task("a"), task("b"), task("c"), task("d")]), principal,
      { traceId: "t", correlationId: "c" });
    expect(value.status).toBe("completed");
    expect(maximum).toBe(2);
  });

  it("skips dependants after a failed required dependency and does not expose its output", async () => {
    const execute = vi.fn(async (envelope) => ({ ...result(envelope), state: "failed" as const, outputRef: undefined }));
    const { runtime: subject } = runtime(execute);
    const value = await subject.run(plan([task("a"), task("b", ["a"])]), principal,
      { traceId: "t", correlationId: "c" });
    expect(value.status).toBe("failed");
    expect(value.tasks.b?.state).toBe("skipped");
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("allows an optional task failure without stopping independent tasks", async () => {
    const execute = vi.fn(async (envelope: AgentTaskEnvelope) => envelope.taskId === "optional"
      ? { ...result(envelope), state: "failed" as const }
      : result(envelope));
    const { runtime: subject } = runtime(execute);
    const value = await subject.run(plan([task("optional", [], false), task("required")]), principal,
      { traceId: "t", correlationId: "c" });
    expect(value.status).toBe("completed_with_errors");
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("aborts timed-out tasks and records a terminal timeout", async () => {
    const execute = vi.fn((_envelope, signal: AbortSignal) => new Promise<AgentTaskResult>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    }));
    const { runtime: subject } = runtime(execute);
    const value = await subject.run(plan([{ ...task("slow"), budget: { ...task("slow").budget, timeoutMs: 5 } }]),
      principal, { traceId: "t", correlationId: "c" });
    expect(value.tasks.slow?.state).toBe("failed");
    expect(value.tasks.slow?.errorCode).toBe("TASK_TIMEOUT");
  });

  it("propagates caller cancellation and prevents pending dispatch", async () => {
    const controller = new AbortController();
    const execute = vi.fn(async (envelope) => {
      controller.abort();
      return result(envelope);
    });
    const { runtime: subject } = runtime(execute);
    const cancelPlan = { ...plan([task("a"), task("b"), task("c")]), limits: { ...plan([task("a"), task("b"), task("c")]).limits, maxParallelTasks: 1 } };
    const value = await subject.run(cancelPlan, principal,
      { traceId: "t", correlationId: "c" }, controller.signal);
    expect(value.status).toBe("cancelled");
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("rejects aggregate task ceilings above the plan budget before dispatch", async () => {
    const valuePlan = {
      ...plan([task("a"), task("b")]),
      limits: { ...plan([task("a"), task("b")]).limits, maxTotalCostUsd: 1 },
    };
    const { runtime: subject, execute } = runtime();
    await expect(subject.run(valuePlan, principal, { traceId: "t", correlationId: "c" }))
      .rejects.toMatchObject({ name: "ExecutionPlanValidationError" });
    expect(execute).not.toHaveBeenCalled();
  });
  it("authorizes only exact principal, tenant, workspace, agent and requested capability scope", async () => {
    const authorizer = new StaticAgentTaskAuthorizer({
      policyVersion: "policy-v1",
      rules: [{
        organizationId: "org-1",
        workspaceId: "ws-1",
        principalId: "principal-1",
        principalType: "application",
        agentId: "research",
        agentVersion: "1.0.0",
        allowedCapabilities: ["web.search", "data.read"],
      }],
    });
    const allowed = await authorizer.authorize({
      task: task("a"),
      manifest,
      principal,
      signal: new AbortController().signal,
    });
    expect(allowed).toEqual({ authorizedCapabilities: ["web.search"], policyVersion: "policy-v1" });
    await expect(authorizer.authorize({
      task: task("a"),
      manifest,
      principal: { ...principal, principalId: "other-principal" },
      signal: new AbortController().signal,
    })).rejects.toMatchObject({ code: "CAPABILITY_AUTHORIZATION_DENIED" });
    await expect(authorizer.authorize({
      task: { ...task("a"), requiredCapabilities: ["data.write"] },
      manifest,
      principal,
      signal: new AbortController().signal,
    })).rejects.toMatchObject({ code: "CAPABILITY_AUTHORIZATION_DENIED" });
  });

  it("rejects duplicate or malformed static agent policy rules", () => {
    const rule = {
      organizationId: "org-1",
      workspaceId: "ws-1",
      principalId: "principal-1",
      principalType: "application" as const,
      agentId: "research",
      allowedCapabilities: ["web.search"],
    };
    expect(() => new StaticAgentTaskAuthorizer({ policyVersion: "p1", rules: [rule, rule] }))
      .toThrow(/Duplicate agent task access rule/);
    expect(() => new StaticAgentTaskAuthorizer({ policyVersion: "", rules: [rule] }))
      .toThrow(/policy version is required/);
  });

  it("resolves only the successful direct dependency output references", async () => {
    const execute = vi.fn(async (envelope: AgentTaskEnvelope, _signal: AbortSignal, context: AgentTaskExecutionContext) => {
      if (envelope.taskId === "b") {
        expect(context.resolveDependencyOutput(envelope.dependencyOutputs[0]!.outputRef)?.summary)
          .toBe("Completed a");
        expect(context.resolveDependencyOutput("runtimeos:run-1:unrelated")).toBeUndefined();
      }
      return result(envelope);
    });
    const { runtime: subject } = runtime(execute);
    const value = await subject.run(plan([task("a"), task("b", ["a"])]), principal,
      { traceId: "t", correlationId: "c" });
    expect(value.status).toBe("completed");
  });

  it("persists terminal checkpoints and returns the same result for a repeated tenant-scoped idempotency key", async () => {
    const store = new InMemoryAgentRunStore();
    const registry = new InMemoryAgentRegistry();
    registry.register(manifest);
    const execute = vi.fn(async (envelope: AgentTaskEnvelope) => result(envelope));
    const subject = new AgentExecutionRuntime({
      registry,
      authorize: async ({ task: current }) => ({ authorizedCapabilities: [...current.requiredCapabilities], policyVersion: "policy-v1" }),
      execute,
      runStore: store,
      generateRunId: () => "durable-run-1",
    });
    const value = await subject.run(plan([task("a")]), principal, { traceId: "trace-1", correlationId: "corr-1" },
      undefined, { idempotencyKey: "request-1" });
    const repeated = await subject.run(plan([task("a")]), principal, { traceId: "trace-1", correlationId: "corr-1" },
      undefined, { idempotencyKey: "request-1" });
    const recovered = await subject.resume(value.runId, principal);
    expect(value.status).toBe("completed");
    expect(repeated.runId).toBe(value.runId);
    expect(recovered.tasks.a?.state).toBe("succeeded");
    expect(execute).toHaveBeenCalledOnce();
    expect((await store.get(value.runId, { tenantId: "org-1", workspaceId: "ws-1", principalId: "principal-1" }))?.revision)
      .toBeGreaterThan(1);
  });

  it("resumes pending tasks with successful dependency outputs rehydrated from the durable checkpoint", async () => {
    const store = new InMemoryAgentRunStore();
    const currentPlan = plan([task("a"), task("b", ["a"])]);
    const prior = { ...result({ taskId: "a", agentId: "research", agentVersion: "1.0.0" }), outputRef: "runtimeos:run-1:a" };
    const timestamp = new Date().toISOString();
    const checkpoint: AgentRunCheckpoint = {
      schemaVersion: 1, revision: 0, runId: "run-1", idempotencyKey: "request-1",
      tenantId: "org-1", workspaceId: "ws-1", principalId: "principal-1",
      plan: currentPlan, trace: { traceId: "trace-1", correlationId: "corr-1" },
      status: "running", startedAt: timestamp, updatedAt: timestamp,
      tasks: {
        a: { taskId: "a", state: "succeeded", startedAt: timestamp, finishedAt: timestamp, result: prior },
        b: { taskId: "b", state: "pending", finishedAt: timestamp },
      },
      results: { a: prior }, totalCostUsd: prior.estimatedCostUsd,
      totalInputTokens: prior.inputTokens, totalOutputTokens: prior.outputTokens,
    };
    await store.create(checkpoint);
    const registry = new InMemoryAgentRegistry();
    registry.register(manifest);
    const execute = vi.fn(async (envelope: AgentTaskEnvelope, _signal: AbortSignal, context: AgentTaskExecutionContext) => {
      expect(envelope.taskId).toBe("b");
      expect(envelope.dependencyOutputs).toEqual([{ taskId: "a", outputRef: prior.outputRef }]);
      expect(context.resolveDependencyOutput(prior.outputRef!)?.summary).toBe(prior.summary);
      expect(context.idempotencyKey).toBe("run-1:b");
      return result(envelope);
    });
    const subject = new AgentExecutionRuntime({
      registry,
      authorize: async ({ task: current }) => ({ authorizedCapabilities: [...current.requiredCapabilities], policyVersion: "policy-v1" }),
      execute, runStore: store,
    });
    const value = await subject.resume("run-1", principal);
    expect(value.status).toBe("completed");
    expect(value.tasks.a?.state).toBe("succeeded");
    expect(value.tasks.b?.state).toBe("succeeded");
    expect(execute).toHaveBeenCalledOnce();
  });

  it("replays interrupted tasks only when the executor explicitly guarantees idempotency", async () => {
    const store = new InMemoryAgentRunStore();
    const currentPlan = plan([task("a")]);
    const timestamp = new Date().toISOString();
    await store.create({
      schemaVersion: 1, revision: 0, runId: "run-2", idempotencyKey: "request-2",
      tenantId: "org-1", workspaceId: "ws-1", principalId: "principal-1",
      plan: currentPlan, trace: { traceId: "trace-2", correlationId: "corr-2" },
      status: "running", startedAt: timestamp, updatedAt: timestamp,
      tasks: { a: { taskId: "a", state: "running", startedAt: timestamp, finishedAt: timestamp } },
      results: {}, totalCostUsd: 0, totalInputTokens: 0, totalOutputTokens: 0,
    });
    const registry = new InMemoryAgentRegistry();
    registry.register(manifest);
    const execute = vi.fn(async (envelope: AgentTaskEnvelope, _signal: AbortSignal, context: AgentTaskExecutionContext) => {
      expect(context.idempotencyKey).toBe("run-2:a");
      return result(envelope);
    });
    const subject = new AgentExecutionRuntime({
      registry, authorize: async ({ task: current }) => ({ authorizedCapabilities: [...current.requiredCapabilities], policyVersion: "policy-v1" }),
      execute, runStore: store, executorSupportsIdempotency: true,
    });
    const value = await subject.resume("run-2", principal);
    expect(value.status).toBe("completed");
    expect(execute).toHaveBeenCalledOnce();
  });

  it("does not automatically replay an interrupted task without an idempotent executor", async () => {
    const store = new InMemoryAgentRunStore();
    const currentPlan = plan([task("a")]);
    const timestamp = new Date().toISOString();
    await store.create({
      schemaVersion: 1, revision: 0, runId: "run-3", idempotencyKey: "request-3",
      tenantId: "org-1", workspaceId: "ws-1", principalId: "principal-1",
      plan: currentPlan, trace: { traceId: "trace-3", correlationId: "corr-3" },
      status: "running", startedAt: timestamp, updatedAt: timestamp,
      tasks: { a: { taskId: "a", state: "running", startedAt: timestamp, finishedAt: timestamp } },
      results: {}, totalCostUsd: 0, totalInputTokens: 0, totalOutputTokens: 0,
    });
    const registry = new InMemoryAgentRegistry();
    registry.register(manifest);
    const execute = vi.fn(async (envelope: AgentTaskEnvelope) => result(envelope));
    const subject = new AgentExecutionRuntime({
      registry, authorize: async ({ task: current }) => ({ authorizedCapabilities: [...current.requiredCapabilities], policyVersion: "policy-v1" }),
      execute, runStore: store,
    });
    const value = await subject.resume("run-3", principal);
    expect(value.status).toBe("failed");
    expect(value.tasks.a?.errorCode).toBe("RUN_INTERRUPTED_OUTCOME_UNKNOWN");
    expect(execute).not.toHaveBeenCalled();
  });

  it("does not disclose checkpoints across tenant, workspace or principal boundaries", async () => {
    const store = new InMemoryAgentRunStore();
    const registry = new InMemoryAgentRegistry();
    registry.register(manifest);
    const subject = new AgentExecutionRuntime({
      registry, authorize: async ({ task: current }) => ({ authorizedCapabilities: [...current.requiredCapabilities], policyVersion: "policy-v1" }),
      execute: async (envelope) => result(envelope), runStore: store,
    });
    const value = await subject.run(plan([task("a")]), principal, { traceId: "t", correlationId: "c" });
    await expect(subject.resume(value.runId, { ...principal, principalId: "other" }))
      .rejects.toMatchObject({ code: "RUN_NOT_FOUND" });
    expect(await store.get(value.runId, { tenantId: "other", workspaceId: "ws-1", principalId: "principal-1" })).toBeNull();
  });

  it("rejects an empty caller-supplied run idempotency key", async () => {
    const { runtime: subject, execute } = runtime();
    await expect(subject.run(plan([task("a")]), principal, { traceId: "t", correlationId: "c" },
      undefined, { idempotencyKey: "   " })).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REQUIRED" });
    expect(execute).not.toHaveBeenCalled();
  });

  it("rejects reuse of a tenant-scoped idempotency key for a different plan", async () => {
    const store = new InMemoryAgentRunStore();
    const registry = new InMemoryAgentRegistry();
    registry.register(manifest);
    const execute = vi.fn(async (envelope: AgentTaskEnvelope) => result(envelope));
    const subject = new AgentExecutionRuntime({
      registry,
      authorize: async ({ task: current }) => ({ authorizedCapabilities: [...current.requiredCapabilities], policyVersion: "policy-v1" }),
      execute, runStore: store,
    });
    await subject.run(plan([task("a")]), principal, { traceId: "t", correlationId: "c" },
      undefined, { idempotencyKey: "reused-key" });
    await expect(subject.run(plan([task("b")]), principal, { traceId: "t", correlationId: "c" },
      undefined, { idempotencyKey: "reused-key" })).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REUSED" });
    expect(execute).toHaveBeenCalledOnce();
  });

  it("rejects a duplicate request while its original durable run is still active", async () => {
    const store = new InMemoryAgentRunStore();
    const currentPlan = plan([task("a")]);
    const timestamp = new Date().toISOString();
    await store.create({
      schemaVersion: 1, revision: 0, runId: "active-run", idempotencyKey: "active-key",
      tenantId: "org-1", workspaceId: "ws-1", principalId: "principal-1",
      plan: currentPlan, trace: { traceId: "t", correlationId: "c" },
      status: "running", startedAt: timestamp, updatedAt: timestamp,
      tasks: {}, results: {}, totalCostUsd: 0, totalInputTokens: 0, totalOutputTokens: 0,
    });
    const registry = new InMemoryAgentRegistry();
    registry.register(manifest);
    const execute = vi.fn(async (envelope: AgentTaskEnvelope) => result(envelope));
    const subject = new AgentExecutionRuntime({
      registry, authorize: async ({ task: current }) => ({ authorizedCapabilities: [...current.requiredCapabilities], policyVersion: "policy-v1" }),
      execute, runStore: store,
    });
    await expect(subject.run(currentPlan, principal, { traceId: "t", correlationId: "c" },
      undefined, { idempotencyKey: "active-key" })).rejects.toMatchObject({ code: "RUN_ALREADY_EXISTS" });
    expect(execute).not.toHaveBeenCalled();
  });

  it("requires a durable store before attempting to resume a run", async () => {
    const { runtime: subject } = runtime();
    await expect(subject.resume("missing-run", principal)).rejects.toMatchObject({ code: "RUN_STORE_UNAVAILABLE" });
  });

  it("persists cancellation when the caller signal is already aborted before dispatch", async () => {
    const store = new InMemoryAgentRunStore();
    const registry = new InMemoryAgentRegistry();
    registry.register(manifest);
    const execute = vi.fn(async (envelope: AgentTaskEnvelope) => result(envelope));
    const subject = new AgentExecutionRuntime({
      registry, authorize: async ({ task: current }) => ({ authorizedCapabilities: [...current.requiredCapabilities], policyVersion: "policy-v1" }),
      execute, runStore: store,
    });
    const controller = new AbortController();
    controller.abort();
    const value = await subject.run(plan([task("a"), task("b")]), principal,
      { traceId: "t", correlationId: "c" }, controller.signal);
    expect(value.status).toBe("cancelled");
    expect(value.tasks.a?.state).toBe("cancelled");
    expect(value.tasks.b?.state).toBe("cancelled");
    expect(execute).not.toHaveBeenCalled();
  });

  it("fails closed when the initial durable checkpoint cannot be written", async () => {
    const store = new InMemoryAgentRunStore();
    vi.spyOn(store, "save").mockRejectedValueOnce(new Error("checkpoint unavailable"));
    const registry = new InMemoryAgentRegistry();
    registry.register(manifest);
    const execute = vi.fn(async (envelope: AgentTaskEnvelope) => result(envelope));
    const subject = new AgentExecutionRuntime({
      registry, authorize: async ({ task: current }) => ({ authorizedCapabilities: [...current.requiredCapabilities], policyVersion: "policy-v1" }),
      execute, runStore: store,
    });
    await expect(subject.run(plan([task("a")]), principal, { traceId: "t", correlationId: "c" }))
      .rejects.toThrow("checkpoint unavailable");
    expect(execute).not.toHaveBeenCalled();
  });

});
