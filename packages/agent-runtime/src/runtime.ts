import { randomUUID } from "node:crypto";
import {
  assertValidExecutionPlan,
  type AgentTask,
  type AgentTaskEnvelope,
  type AgentTaskResult,
  type DependencyOutputRef,
  type ExecutionPlan,
  type ExecutionPlanStatus,
  type ExecutionTaskState,
  type ExecutionTraceContext,
} from "@ai-gateway/agent-orchestration";
import type { AgentManifest, InMemoryAgentRegistry } from "@ai-gateway/agent-registry";
import type { PolicyAuthorizationContext } from "@ai-gateway/policy-engine";
import type { ToolInvocationRuntime } from "@ai-gateway/tool-runtime";
import type { AgentRunCheckpoint, AgentRunScope, AgentRunStore } from "./agent-run-store.js";

export interface AgentTaskAuthorization {
  readonly authorizedCapabilities: readonly string[];
  readonly policyVersion: string;
}

export type AgentTaskAuthorizer = (input: {
  readonly task: AgentTask;
  readonly manifest: AgentManifest;
  readonly principal: PolicyAuthorizationContext;
  readonly signal: AbortSignal;
}) => Promise<AgentTaskAuthorization>;

export interface AgentTaskExecutionContext {
  readonly authorization: PolicyAuthorizationContext;
  /** Resolves only a direct dependency reference supplied in this task envelope. */
  readonly resolveDependencyOutput: (outputRef: string) => AgentTaskResult | undefined;
  /** Invokes a registered tool through a fresh, exact-scope Control Plane authorization decision. */
  readonly invokeTool: (input: { toolId: string; toolVersion: string; arguments: unknown; idempotencyKey: string }) => Promise<unknown>;
  /** Stable across retries/resume; adapters must pass it to side-effecting downstream systems. */
  readonly idempotencyKey: string;
}

export type AgentTaskExecutor = (
  envelope: AgentTaskEnvelope,
  signal: AbortSignal,
  context: AgentTaskExecutionContext,
) => Promise<AgentTaskResult>;

export interface AgentRuntimeOptions {
  readonly registry: InMemoryAgentRegistry;
  /** Must revalidate principal, tenant/workspace, manifest version and each requested capability. */
  readonly authorize: AgentTaskAuthorizer;
  /** Must route through RuntimeOS's shared governed execution path and honor AbortSignal. */
  readonly execute: AgentTaskExecutor;
  readonly toolRuntime?: ToolInvocationRuntime;
  readonly runStore?: AgentRunStore;
  /** Enable automatic replay of interrupted tasks only when the executor honors context.idempotencyKey. */
  readonly executorSupportsIdempotency?: boolean;
  readonly now?: () => number;
  readonly generateRunId?: () => string;
}

export interface AgentTaskRunRecord {
  readonly taskId: string;
  readonly state: ExecutionTaskState;
  readonly startedAt?: string;
  readonly finishedAt: string;
  readonly result?: AgentTaskResult;
  readonly errorCode?: string;
}

export interface AgentRunResult {
  readonly runId: string;
  readonly planId: string;
  readonly status: ExecutionPlanStatus;
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly principalId: string;
  readonly trace: ExecutionTraceContext;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly tasks: Readonly<Record<string, AgentTaskRunRecord>>;
  readonly totalCostUsd: number;
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
}

export class AgentExecutionRuntimeError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "AgentExecutionRuntimeError";
    this.code = code;
  }
}

function immutable<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) immutable(child);
  }
  return value;
}

function assertIdentity(plan: ExecutionPlan, principal: PolicyAuthorizationContext): void {
  if (plan.tenantId !== principal.tenant.organizationId) {
    throw new AgentExecutionRuntimeError("TENANT_SCOPE_MISMATCH", "Plan tenant does not match the authenticated principal.");
  }
  if (!principal.tenant.workspaceId || plan.workspaceId !== principal.tenant.workspaceId) {
    throw new AgentExecutionRuntimeError("WORKSPACE_SCOPE_MISMATCH", "Plan workspace does not match the authenticated principal.");
  }
  if (plan.requestedBy !== principal.principalId) {
    throw new AgentExecutionRuntimeError("PRINCIPAL_SCOPE_MISMATCH", "Plan requester does not match the authenticated principal.");
  }
}

function taskResultWithinBudget(task: AgentTask, result: AgentTaskResult): boolean {
  return typeof result.summary === "string" && Array.isArray(result.evidenceRefs) &&
    Array.isArray(result.assumptions) && Array.isArray(result.unknowns) &&
    Array.isArray(result.proposedActions) && Array.isArray(result.warnings) &&
    Number.isFinite(result.estimatedCostUsd) && Number.isInteger(result.inputTokens) &&
    Number.isInteger(result.outputTokens) && Number.isFinite(result.latencyMs) &&
    result.taskId === task.id &&
    result.agentId === task.agentId &&
    result.agentVersion === task.agentVersion &&
    result.estimatedCostUsd >= 0 &&
    result.estimatedCostUsd <= task.budget.maxCostUsd &&
    result.inputTokens >= 0 &&
    result.inputTokens <= task.budget.maxInputTokens &&
    result.outputTokens >= 0 &&
    result.outputTokens <= task.budget.maxOutputTokens &&
    result.latencyMs >= 0;
}

function withAbort<T>(
  operation: Promise<T>,
  signal: AbortSignal,
  code: string,
  message: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    const onAbort = () => {
      cleanup();
      reject(new AgentExecutionRuntimeError(code, message));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    operation.then(
      (value) => { cleanup(); resolve(value); },
      (error: unknown) => { cleanup(); reject(error); },
    );
  });
}

function asErrorCode(error: unknown): string {
  if (error instanceof AgentExecutionRuntimeError) return error.code;
  if (error instanceof Error && error.name === "AbortError") return "TASK_CANCELLED";
  return "TASK_EXECUTION_FAILED";
}

export class AgentExecutionRuntime {
  private readonly registry: InMemoryAgentRegistry;
  private readonly authorizeTask: AgentTaskAuthorizer;
  private readonly executeTask: AgentTaskExecutor;
  private readonly toolRuntime?: ToolInvocationRuntime;
  private readonly runStore?: AgentRunStore;
  private readonly executorSupportsIdempotency: boolean;
  private readonly now: () => number;
  private readonly generateRunId: () => string;

  constructor(options: AgentRuntimeOptions) {
    this.registry = options.registry;
    this.authorizeTask = options.authorize;
    this.executeTask = options.execute;
    this.toolRuntime = options.toolRuntime;
    this.runStore = options.runStore;
    this.executorSupportsIdempotency = options.executorSupportsIdempotency ?? false;
    this.now = options.now ?? Date.now;
    this.generateRunId = options.generateRunId ?? randomUUID;
  }

  async run(
    plan: ExecutionPlan,
    principal: PolicyAuthorizationContext,
    trace: ExecutionTraceContext,
    signal?: AbortSignal,
    options: { readonly idempotencyKey?: string } = {},
  ): Promise<AgentRunResult> {
    return this.execute(plan, principal, trace, signal, undefined, options.idempotencyKey);
  }

  async resume(
    runId: string,
    principal: PolicyAuthorizationContext,
    signal?: AbortSignal,
  ): Promise<AgentRunResult> {
    if (!this.runStore) {
      throw new AgentExecutionRuntimeError("RUN_STORE_UNAVAILABLE", "Durable run recovery requires an AgentRunStore.");
    }
    const scope: AgentRunScope = {
      tenantId: principal.tenant.organizationId,
      workspaceId: principal.tenant.workspaceId ?? "",
      principalId: principal.principalId,
    };
    const checkpoint = await this.runStore.get(runId, scope);
    if (!checkpoint) {
      throw new AgentExecutionRuntimeError("RUN_NOT_FOUND", "The scoped agent run does not exist.");
    }
    assertIdentity(checkpoint.plan, principal);
    if (checkpoint.status !== "running") return this.resultFromCheckpoint(checkpoint);
    return this.execute(checkpoint.plan, principal, checkpoint.trace, signal, checkpoint, checkpoint.idempotencyKey);
  }

  private resultFromCheckpoint(checkpoint: AgentRunCheckpoint): AgentRunResult {
    return immutable({
      runId: checkpoint.runId,
      planId: checkpoint.plan.id,
      status: checkpoint.status,
      tenantId: checkpoint.tenantId,
      workspaceId: checkpoint.workspaceId,
      principalId: checkpoint.principalId,
      trace: checkpoint.trace,
      startedAt: checkpoint.startedAt,
      finishedAt: checkpoint.updatedAt,
      tasks: checkpoint.tasks,
      totalCostUsd: checkpoint.totalCostUsd,
      totalInputTokens: checkpoint.totalInputTokens,
      totalOutputTokens: checkpoint.totalOutputTokens,
    });
  }

  private async execute(
    plan: ExecutionPlan,
    principal: PolicyAuthorizationContext,
    trace: ExecutionTraceContext,
    signal?: AbortSignal,
    resumeCheckpoint?: AgentRunCheckpoint,
    suppliedIdempotencyKey?: string,
  ): Promise<AgentRunResult> {
    assertValidExecutionPlan(plan);
    assertIdentity(plan, principal);
    if (!trace.traceId.trim() || !trace.correlationId.trim()) {
      throw new AgentExecutionRuntimeError("TRACE_CONTEXT_REQUIRED", "Trace and correlation identifiers are required.");
    }

    const manifests = new Map<string, AgentManifest>();
    for (const task of plan.tasks) {
      const manifest = this.registry.get(task.agentId);
      if (!manifest || manifest.version !== task.agentVersion) {
        throw new AgentExecutionRuntimeError("AGENT_VERSION_UNAVAILABLE", "Agent manifest is missing or its version is not active: " + task.agentId);
      }
      if (task.requiredCapabilities.some((capability) => !manifest.toolCapabilities.includes(capability))) {
        throw new AgentExecutionRuntimeError("CAPABILITY_NOT_DECLARED", "Task requests a capability not declared by its agent manifest: " + task.id);
      }
      manifests.set(task.id, manifest);
    }

    const started = resumeCheckpoint ? Date.parse(resumeCheckpoint.startedAt) : this.now();
    if (
      plan.limits.maxPlanDurationMs > 2_147_483_647 ||
      plan.tasks.some((task) => task.budget.timeoutMs > 2_147_483_647)
    ) {
      throw new AgentExecutionRuntimeError("PLAN_TIMER_LIMIT_EXCEEDED", "Plan or task timeout exceeds the supported timer bound.");
    }
    const deadline = started + plan.limits.maxPlanDurationMs;
    const runId = resumeCheckpoint?.runId ?? this.generateRunId();
    const idempotencyKey = resumeCheckpoint?.idempotencyKey ?? suppliedIdempotencyKey ?? runId;
    if (!idempotencyKey.trim()) {
      throw new AgentExecutionRuntimeError("IDEMPOTENCY_KEY_REQUIRED", "A non-empty run idempotency key is required.");
    }
    const states: Record<string, ExecutionTaskState> = Object.create(null) as Record<string, ExecutionTaskState>;
    const records: Record<string, AgentTaskRunRecord> = Object.create(null) as Record<string, AgentTaskRunRecord>;
    const results = new Map<string, AgentTaskResult>(Object.entries(resumeCheckpoint?.results ?? {}));
    const outputStore = new Map<string, AgentTaskResult>();
    for (const task of plan.tasks) states[task.id] = "pending";
    if (resumeCheckpoint) {
      for (const [taskId, record] of Object.entries(resumeCheckpoint.tasks)) {
        states[taskId] = record.state;
        records[taskId] = record;
      }
      for (const result of results.values()) {
        if (result.state === "succeeded" && result.outputRef) outputStore.set(result.outputRef, result);
      }
    }

    let stopScheduling = false;
    let requiredFailure = false;
    let totalCostUsd = resumeCheckpoint?.totalCostUsd ?? 0;
    let totalInputTokens = resumeCheckpoint?.totalInputTokens ?? 0;
    let totalOutputTokens = resumeCheckpoint?.totalOutputTokens ?? 0;
    let checkpointRevision = resumeCheckpoint?.revision ?? 0;
    if (this.runStore && !resumeCheckpoint) {
      const initial: AgentRunCheckpoint = immutable({
        schemaVersion: 1,
        revision: 0,
        runId,
        idempotencyKey,
        plan,
        trace: { ...trace },
        status: "running" as const,
        tenantId: plan.tenantId,
        workspaceId: plan.workspaceId,
        principalId: principal.principalId,
        startedAt: new Date(started).toISOString(),
        updatedAt: new Date(started).toISOString(),
        tasks: {},
        results: {},
        totalCostUsd: 0,
        totalInputTokens: 0,
        totalOutputTokens: 0,
      });
      const created = await this.runStore.create(initial);
      if (!created.created) {
        if (JSON.stringify(created.checkpoint.plan) !== JSON.stringify(plan)) {
          throw new AgentExecutionRuntimeError("IDEMPOTENCY_KEY_REUSED", "The tenant-scoped idempotency key was already used for a different execution plan.");
        }
        if (created.checkpoint.status !== "running") return this.resultFromCheckpoint(created.checkpoint);
        throw new AgentExecutionRuntimeError("RUN_ALREADY_EXISTS", "A run with this tenant-scoped idempotency key is already in progress.");
      }
      checkpointRevision = created.checkpoint.revision;
    }
    if (resumeCheckpoint) {
      for (const task of plan.tasks) {
        if (states[task.id] === "running") {
          if (this.executorSupportsIdempotency) {
            states[task.id] = "pending";
            delete records[task.id];
          } else {
            const priorStartedAt = records[task.id]?.startedAt;
            states[task.id] = "failed";
            records[task.id] = immutable({
              taskId: task.id,
              state: "failed" as const,
              ...(priorStartedAt ? { startedAt: priorStartedAt } : {}),
              finishedAt: new Date(this.now()).toISOString(),
              errorCode: "RUN_INTERRUPTED_OUTCOME_UNKNOWN",
            });
          }
        }
      }
      for (const task of plan.tasks) {
        const state = states[task.id];
        if (task.required && (state === "failed" || state === "cancelled" || state === "skipped")) {
          requiredFailure = true;
          stopScheduling = true;
        }
      }
    }
    let persistQueue: Promise<void> = Promise.resolve();
    const persistCheckpoint = async (status: ExecutionPlanStatus = "running"): Promise<void> => {
      if (!this.runStore) return;
      persistQueue = persistQueue.then(async () => {
        const nextRevision = checkpointRevision + 1;
        const checkpoint: AgentRunCheckpoint = immutable({
          schemaVersion: 1,
          revision: nextRevision,
          runId,
          idempotencyKey,
          plan,
          trace: { ...trace },
          status,
          tenantId: plan.tenantId,
          workspaceId: plan.workspaceId,
          principalId: principal.principalId,
          startedAt: new Date(started).toISOString(),
          updatedAt: new Date(this.now()).toISOString(),
          tasks: { ...records },
          results: Object.fromEntries(results.entries()),
          totalCostUsd,
          totalInputTokens,
          totalOutputTokens,
        });
        const saved = await this.runStore!.save(checkpoint, checkpointRevision);
        checkpointRevision = saved.revision;
      });
      await persistQueue;
    };
    await persistCheckpoint();
    const rootController = new AbortController();
    const relayAbort = () => rootController.abort(signal?.reason);
    if (signal?.aborted) relayAbort();
    else signal?.addEventListener("abort", relayAbort, { once: true });
    const planTimer = setTimeout(() => rootController.abort(new Error("Plan deadline exceeded")), Math.max(0, deadline - this.now()));

    const executeOne = async (task: AgentTask): Promise<void> => {
      const taskStarted = this.now();
      const taskController = new AbortController();
      const relayPlanAbort = () => taskController.abort(rootController.signal.reason);
      rootController.signal.addEventListener("abort", relayPlanAbort, { once: true });
      const timeout = setTimeout(() => taskController.abort(new Error("Task deadline exceeded")), task.budget.timeoutMs);
      states[task.id] = "running";
      records[task.id] = immutable({ taskId: task.id, state: "running", startedAt: new Date(taskStarted).toISOString(), finishedAt: new Date(taskStarted).toISOString() });
      try {
        await persistCheckpoint();
        if (taskController.signal.aborted) throw new AgentExecutionRuntimeError("TASK_CANCELLED", "Task was cancelled before dispatch.");
        const manifest = manifests.get(task.id)!;
        const authorization = await withAbort(
          this.authorizeTask({ task, manifest, principal, signal: taskController.signal }),
          taskController.signal,
          rootController.signal.aborted ? "RUN_CANCELLED_OR_DEADLINE" : "TASK_TIMEOUT",
          "Agent task authorization was cancelled or exceeded its deadline.",
        );
        const allowed = new Set(authorization.authorizedCapabilities);
        if (authorization.policyVersion.trim().length === 0 ||
            allowed.size !== authorization.authorizedCapabilities.length ||
            task.requiredCapabilities.some((capability) => !allowed.has(capability)) ||
            authorization.authorizedCapabilities.some((capability) => !task.requiredCapabilities.includes(capability))) {
          throw new AgentExecutionRuntimeError("CAPABILITY_AUTHORIZATION_DENIED", "Control Plane did not authorize the exact requested capability set.");
        }
        const dependencyOutputs: DependencyOutputRef[] = task.dependencies.flatMap((dependencyId) => {
          const result = results.get(dependencyId);
          return result?.outputRef ? [{ taskId: dependencyId, outputRef: result.outputRef }] : [];
        });
        const envelope: AgentTaskEnvelope = immutable({
          taskId: task.id,
          planId: plan.id,
          runId,
          tenantId: plan.tenantId,
          workspaceId: plan.workspaceId,
          principalId: principal.principalId,
          agentId: task.agentId,
          agentVersion: task.agentVersion,
          objective: task.objective,
          successCriteria: [...task.successCriteria],
          constraints: [...task.constraints],
          contextRefs: [...task.contextRefs],
          evidenceRefs: [...task.evidenceRefs],
          dependencyOutputs,
          authorizedCapabilities: [...authorization.authorizedCapabilities],
          authorizationPolicyVersion: authorization.policyVersion,
          budget: { ...task.budget },
          trace: { ...trace },
        });
        const permittedOutputRefs = new Set(dependencyOutputs.map((item) => item.outputRef));
        const executionContext: AgentTaskExecutionContext = {
          authorization: principal,
          idempotencyKey: `${runId}:${task.id}`,
          resolveDependencyOutput: (outputRef) =>
            permittedOutputRefs.has(outputRef) ? outputStore.get(outputRef) : undefined,
          invokeTool: (input) => {
            if (!this.toolRuntime) {
              return Promise.reject(new AgentExecutionRuntimeError("TOOL_RUNTIME_UNAVAILABLE", "Governed tool invocation is not configured."));
            }
            return this.toolRuntime.invoke({
              ...input,
              principal: {
                tenantId: plan.tenantId,
                workspaceId: plan.workspaceId,
                principalId: principal.principalId,
                principalType: principal.principalType,
                agentId: task.agentId,
                agentVersion: task.agentVersion,
                taskId: task.id,
                runId,
                traceId: trace.traceId,
                correlationId: trace.correlationId,
              },
              signal: taskController.signal,
            });
          },
        };
        const result = await withAbort(
          this.executeTask(envelope, taskController.signal, executionContext),
          taskController.signal,
          rootController.signal.aborted ? "RUN_CANCELLED_OR_DEADLINE" : "TASK_TIMEOUT",
          rootController.signal.aborted
            ? "Agent run was cancelled or exceeded its deadline."
            : "Agent task exceeded its timeout.",
        );
        if (!taskResultWithinBudget(task, result)) {
          throw new AgentExecutionRuntimeError("TASK_RESULT_OUT_OF_BOUNDS", "Agent result identity, cost or token usage exceeded its task envelope.");
        }
        const storedResult = immutable({
          ...result,
          ...(result.state === "succeeded"
            ? { outputRef: `runtimeos:${runId}:${task.id}` }
            : {}),
        });
        results.set(task.id, storedResult);
        if (storedResult.state === "succeeded" && storedResult.outputRef) {
          outputStore.set(storedResult.outputRef, storedResult);
        }
        totalCostUsd += result.estimatedCostUsd;
        totalInputTokens += result.inputTokens;
        totalOutputTokens += result.outputTokens;
        if (totalCostUsd > plan.limits.maxTotalCostUsd) {
          throw new AgentExecutionRuntimeError("PLAN_BUDGET_EXCEEDED", "Aggregate actual task spend exceeded the plan budget.");
        }
        const terminalState: ExecutionTaskState = result.state;
        states[task.id] = terminalState;
        records[task.id] = immutable({
          taskId: task.id,
          state: terminalState,
          startedAt: new Date(taskStarted).toISOString(),
          finishedAt: new Date(this.now()).toISOString(),
          result: storedResult,
          ...(result.errorCode ? { errorCode: result.errorCode } : {}),
        });
        if (task.required && result.state !== "succeeded") {
          stopScheduling = true;
          requiredFailure = true;
        }
        await persistCheckpoint();
      } catch (error) {
        const code = asErrorCode(error);
        const terminalState: ExecutionTaskState =
          code === "TASK_CANCELLED" || code === "RUN_CANCELLED_OR_DEADLINE" ? "cancelled" : "failed";
        states[task.id] = terminalState;
        records[task.id] = immutable({
          taskId: task.id,
          state: terminalState,
          startedAt: new Date(taskStarted).toISOString(),
          finishedAt: new Date(this.now()).toISOString(),
          errorCode: code,
        });
        if (task.required) {
          stopScheduling = true;
          requiredFailure = true;
        }
        await persistCheckpoint();
      } finally {
        clearTimeout(timeout);
        rootController.signal.removeEventListener("abort", relayPlanAbort);
      }
    };

    try {
      const pending = new Map(plan.tasks.filter((task) => states[task.id] === "pending").map((task) => [task.id, task]));
      while (pending.size > 0) {
        if (rootController.signal.aborted || this.now() >= deadline || stopScheduling) break;
        for (const task of pending.values()) {
          if (task.dependencies.some((dependencyId) => states[dependencyId] === "failed" || states[dependencyId] === "skipped" || states[dependencyId] === "cancelled")) {
            states[task.id] = "skipped";
            records[task.id] = immutable({ taskId: task.id, state: "skipped", finishedAt: new Date(this.now()).toISOString(), errorCode: "DEPENDENCY_NOT_SUCCEEDED" });
            pending.delete(task.id);
            await persistCheckpoint();
          }
        }
        const ready = [...pending.values()]
          .filter((task) => task.dependencies.every((dependencyId) => states[dependencyId] === "succeeded"))
          .sort((a, b) => a.id.localeCompare(b.id))
          .slice(0, plan.limits.maxParallelTasks);
        if (ready.length === 0) {
          if (pending.size > 0 && !rootController.signal.aborted && !stopScheduling) {
            await Promise.resolve();
            if ([...pending.values()].every((task) => task.dependencies.some((dependencyId) => states[dependencyId] !== "succeeded"))) break;
          }
          break;
        }
        for (const task of ready) pending.delete(task.id);
        await Promise.all(ready.map(executeOne));
      }
      for (const task of pending.values()) {
        const state: ExecutionTaskState = rootController.signal.aborted ? "cancelled" : "skipped";
        states[task.id] = state;
        records[task.id] = immutable({ taskId: task.id, state, finishedAt: new Date(this.now()).toISOString(), errorCode: stopScheduling ? "REQUIRED_TASK_FAILED" : "RUN_NOT_DISPATCHED" });
        await persistCheckpoint();
      }
    } finally {
      clearTimeout(planTimer);
      signal?.removeEventListener("abort", relayAbort);
    }

    const taskStates = Object.values(states);
    const cancelled = taskStates.includes("cancelled");
    const status: ExecutionPlanStatus = cancelled ? "cancelled" : requiredFailure ? "failed" :
      taskStates.includes("failed") || taskStates.includes("skipped") ? "completed_with_errors" : "completed";
    const finalResult: AgentRunResult = immutable({
      runId,
      planId: plan.id,
      status,
      tenantId: plan.tenantId,
      workspaceId: plan.workspaceId,
      principalId: principal.principalId,
      trace: { ...trace },
      startedAt: new Date(started).toISOString(),
      finishedAt: new Date(this.now()).toISOString(),
      tasks: records,
      totalCostUsd,
      totalInputTokens,
      totalOutputTokens,
    });
    await persistCheckpoint(status);
    return finalResult;
  }
}