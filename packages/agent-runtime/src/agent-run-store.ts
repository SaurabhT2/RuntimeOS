import type {
  AgentTaskResult,
  ExecutionPlan,
  ExecutionPlanStatus,
  ExecutionTraceContext,
} from "@ai-gateway/agent-orchestration";

export interface AgentRunScope {
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly principalId: string;
}

export interface AgentRunCheckpointTask {
  readonly taskId: string;
  readonly state: "pending" | "running" | "succeeded" | "failed" | "skipped" | "cancelled";
  readonly startedAt?: string;
  readonly finishedAt: string;
  readonly result?: AgentTaskResult;
  readonly errorCode?: string;
}

/** Durable, versioned snapshot. Successful task outputs are included so dependencies can be rehydrated after restart. */
export interface AgentRunCheckpoint extends AgentRunScope {
  readonly schemaVersion: 1;
  readonly revision: number;
  readonly runId: string;
  readonly idempotencyKey: string;
  readonly plan: ExecutionPlan;
  readonly trace: ExecutionTraceContext;
  readonly status: ExecutionPlanStatus;
  readonly startedAt: string;
  readonly updatedAt: string;
  readonly tasks: Readonly<Record<string, AgentRunCheckpointTask>>;
  readonly results: Readonly<Record<string, AgentTaskResult>>;
  readonly totalCostUsd: number;
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
}

export interface AgentRunStore {
  /** Creates a run atomically. A repeated tenant-scoped idempotency key returns the original checkpoint. */
  create(checkpoint: AgentRunCheckpoint): Promise<{ created: boolean; checkpoint: AgentRunCheckpoint }>;
  /** Tenant/workspace/principal-scoped lookup; a scope mismatch is indistinguishable from a missing run. */
  get(runId: string, scope: AgentRunScope): Promise<AgentRunCheckpoint | null>;
  /** Compare-and-swap checkpoint update; concurrent writers cannot silently overwrite a newer revision. */
  save(checkpoint: AgentRunCheckpoint, expectedRevision: number): Promise<AgentRunCheckpoint>;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function scopeKey(scope: AgentRunScope): string {
  return [scope.tenantId, scope.workspaceId, scope.principalId].join("\u0000");
}

export class AgentRunStoreError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "AgentRunStoreError";
    this.code = code;
  }
}

/** Test/development store. It has process-local durability only and is not suitable for multi-instance production. */
export class InMemoryAgentRunStore implements AgentRunStore {
  private readonly runs = new Map<string, AgentRunCheckpoint>();
  private readonly idempotency = new Map<string, string>();

  async create(checkpoint: AgentRunCheckpoint): Promise<{ created: boolean; checkpoint: AgentRunCheckpoint }> {
    const key = scopeKey(checkpoint) + "\u0000" + checkpoint.idempotencyKey;
    const existingId = this.idempotency.get(key);
    if (existingId) {
      const existing = this.runs.get(existingId);
      if (existing) return { created: false, checkpoint: clone(existing) };
    }
    if (this.runs.has(checkpoint.runId)) {
      throw new AgentRunStoreError("RUN_ID_CONFLICT", "The run identifier is already in use.");
    }
    const value = clone(checkpoint);
    this.runs.set(value.runId, value);
    this.idempotency.set(key, value.runId);
    return { created: true, checkpoint: clone(value) };
  }

  async get(runId: string, scope: AgentRunScope): Promise<AgentRunCheckpoint | null> {
    const value = this.runs.get(runId);
    return value && scopeKey(value) === scopeKey(scope) ? clone(value) : null;
  }

  async save(checkpoint: AgentRunCheckpoint, expectedRevision: number): Promise<AgentRunCheckpoint> {
    const current = this.runs.get(checkpoint.runId);
    if (!current || scopeKey(current) !== scopeKey(checkpoint)) {
      throw new AgentRunStoreError("RUN_NOT_FOUND", "The scoped agent run does not exist.");
    }
    if (current.revision !== expectedRevision || checkpoint.revision !== expectedRevision + 1) {
      throw new AgentRunStoreError("RUN_CHECKPOINT_CONFLICT", "The agent run checkpoint revision changed concurrently.");
    }
    const value = clone(checkpoint);
    this.runs.set(value.runId, value);
    return clone(value);
  }
}

export interface AgentRunSqlExecutor {
  query<Row = Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[]; rowCount?: number | null }>;
}

function parseCheckpoint(value: unknown): AgentRunCheckpoint {
  const parsed = typeof value === "string" ? JSON.parse(value) as unknown : value;
  if (!parsed || typeof parsed !== "object") {
    throw new AgentRunStoreError("RUN_CHECKPOINT_CORRUPT", "Stored agent run checkpoint is not a JSON object.");
  }
  const checkpoint = parsed as AgentRunCheckpoint;
  if (checkpoint.schemaVersion !== 1 || !Number.isSafeInteger(checkpoint.revision) ||
      !checkpoint.runId || !checkpoint.tenantId || !checkpoint.workspaceId || !checkpoint.principalId ||
      !checkpoint.plan || !checkpoint.tasks || !checkpoint.results ||
      !Number.isFinite(Date.parse(checkpoint.startedAt)) || !Number.isFinite(Date.parse(checkpoint.updatedAt))) {
    throw new AgentRunStoreError("RUN_CHECKPOINT_CORRUPT", "Stored agent run checkpoint failed structural validation.");
  }
  return checkpoint;
}

/** PostgreSQL-backed run/checkpoint store. Apply migrations/001_agent_run_checkpoints.sql before use. */
export class PostgresAgentRunStore implements AgentRunStore {
  constructor(private readonly db: AgentRunSqlExecutor) {}

  async create(checkpoint: AgentRunCheckpoint): Promise<{ created: boolean; checkpoint: AgentRunCheckpoint }> {
    const inserted = await this.db.query<{ checkpoint: unknown }>(
      `INSERT INTO runtimeos_agent_runs
        (run_id, tenant_id, workspace_id, principal_id, idempotency_key, revision, status, checkpoint, started_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::timestamptz,$10::timestamptz)
       ON CONFLICT DO NOTHING
       RETURNING checkpoint`,
      [checkpoint.runId, checkpoint.tenantId, checkpoint.workspaceId, checkpoint.principalId,
        checkpoint.idempotencyKey, checkpoint.revision, checkpoint.status, JSON.stringify(checkpoint),
        checkpoint.startedAt, checkpoint.updatedAt],
    );
    if (inserted.rows[0]) return { created: true, checkpoint: parseCheckpoint(inserted.rows[0].checkpoint) };
    const existing = await this.db.query<{ checkpoint: unknown }>(
      `SELECT checkpoint FROM runtimeos_agent_runs
       WHERE tenant_id=$1 AND workspace_id=$2 AND principal_id=$3 AND idempotency_key=$4`,
      [checkpoint.tenantId, checkpoint.workspaceId, checkpoint.principalId, checkpoint.idempotencyKey],
    );
    if (existing.rows[0]) return { created: false, checkpoint: parseCheckpoint(existing.rows[0].checkpoint) };
    throw new AgentRunStoreError("RUN_ID_CONFLICT", "The run identifier is already in use.");
  }

  async get(runId: string, scope: AgentRunScope): Promise<AgentRunCheckpoint | null> {
    const result = await this.db.query<{ checkpoint: unknown }>(
      `SELECT checkpoint FROM runtimeos_agent_runs
       WHERE run_id=$1 AND tenant_id=$2 AND workspace_id=$3 AND principal_id=$4`,
      [runId, scope.tenantId, scope.workspaceId, scope.principalId],
    );
    return result.rows[0] ? parseCheckpoint(result.rows[0].checkpoint) : null;
  }

  async save(checkpoint: AgentRunCheckpoint, expectedRevision: number): Promise<AgentRunCheckpoint> {
    if (checkpoint.revision !== expectedRevision + 1) {
      throw new AgentRunStoreError("RUN_CHECKPOINT_CONFLICT", "Checkpoint revision must increment exactly once.");
    }
    const result = await this.db.query(
      `UPDATE runtimeos_agent_runs
       SET revision=$6, status=$7, checkpoint=$8::jsonb, updated_at=$9::timestamptz
       WHERE run_id=$1 AND tenant_id=$2 AND workspace_id=$3 AND principal_id=$4 AND revision=$5`,
      [checkpoint.runId, checkpoint.tenantId, checkpoint.workspaceId, checkpoint.principalId,
        expectedRevision, checkpoint.revision, checkpoint.status, JSON.stringify(checkpoint), checkpoint.updatedAt],
    );
    if ((result.rowCount ?? 0) !== 1) {
      throw new AgentRunStoreError("RUN_CHECKPOINT_CONFLICT", "The scoped agent run checkpoint was missing or changed concurrently.");
    }
    return checkpoint;
  }
}
