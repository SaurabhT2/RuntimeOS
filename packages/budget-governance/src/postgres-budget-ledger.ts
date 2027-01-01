import type {
  BudgetLedger,
  BudgetSpendMetadata,
  BudgetTenantRef,
  BudgetUsageQuery,
  BudgetUsageRecord,
  BudgetUsageSummary,
} from "./types.js";

export interface BudgetSqlExecutor {
  query<Row = Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[]; rowCount?: number | null }>;
}

/**
 * PostgreSQL-backed, append-only usage ledger. Apply
 * migrations/001_budget_usage_ledger.sql before constructing this store.
 * The unique tenant/application/request key makes retries idempotent.
 */
export class PostgresBudgetLedger implements BudgetLedger {
  readonly durability = "durable" as const;

  constructor(private readonly db: BudgetSqlExecutor) {}

  async recordSpend(
    tenant: BudgetTenantRef,
    providerId: string,
    costUsd: number,
    metadata?: BudgetSpendMetadata,
  ): Promise<void> {
    if (
      !metadata?.requestId?.trim() ||
      !metadata.applicationId?.trim() ||
      !metadata.modelId?.trim()
    ) {
      throw new Error("Durable budget writes require requestId, applicationId, and modelId.");
    }
    if (!providerId.trim() || !Number.isFinite(costUsd) || costUsd < 0) {
      throw new Error("Budget usage provider and non-negative finite cost are required.");
    }
    await this.db.query(
      `INSERT INTO runtimeos_budget_usage
        (organization_id, workspace_id, project_id, user_id, application_id,
         request_id, correlation_id, provider_id, model_id, cost_usd,
         input_tokens, output_tokens, recorded_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,COALESCE($13::timestamptz, now()))
       ON CONFLICT (organization_id, workspace_key, project_key, application_id, request_id)
       DO NOTHING`,
      [
        tenant.organizationId,
        tenant.workspaceId ?? null,
        tenant.projectId ?? null,
        tenant.userId ?? null,
        metadata.applicationId,
        metadata.requestId,
        metadata.correlationId ?? null,
        providerId,
        metadata.modelId,
        costUsd,
        metadata.inputTokens ?? 0,
        metadata.outputTokens ?? 0,
        metadata.recordedAt ?? null,
      ],
    );
  }

  async getSpend(
    tenant: BudgetTenantRef,
    window: "day" | "month",
    providerId?: string,
  ): Promise<number> {
    const result = await this.db.query<{ total: string | number | null }>(
      `SELECT COALESCE(SUM(cost_usd), 0)::text AS total
       FROM runtimeos_budget_usage
       WHERE organization_id = $1
         AND workspace_key = COALESCE($2, '')
         AND ($3::text IS NULL OR provider_id = $3)
         AND recorded_at >= date_trunc($4, now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
      [
        tenant.organizationId,
        tenant.workspaceId ?? null,
        providerId ?? null,
        window === "day" ? "day" : "month",
      ],
    );
    return Number(result.rows[0]?.total ?? 0);
  }

  async listUsage(query: BudgetUsageQuery): Promise<{ items: BudgetUsageRecord[]; total: number }> {
    const values = [
      query.tenant.organizationId,
      query.tenant.workspaceId ?? null,
      query.tenant.projectId ?? null,
      query.tenant.userId ?? null,
      query.applicationId ?? null,
      query.providerId ?? null,
      query.modelId ?? null,
      query.from ?? null,
      query.to ?? null,
      query.limit,
      query.offset,
    ];
    const where = `organization_id = $1
      AND workspace_key = COALESCE($2, '')
      AND ($3::text IS NULL OR project_id IS NOT DISTINCT FROM $3)
      AND ($4::text IS NULL OR user_id IS NOT DISTINCT FROM $4)
      AND ($5::text IS NULL OR application_id = $5)
      AND ($6::text IS NULL OR provider_id = $6)
      AND ($7::text IS NULL OR model_id = $7)
      AND ($8::timestamptz IS NULL OR recorded_at >= $8)
      AND ($9::timestamptz IS NULL OR recorded_at < $9)`;
    const [rows, count] = await Promise.all([
      this.db.query<Record<string, unknown>>(
        `SELECT organization_id, workspace_id, project_id, user_id, application_id,
                request_id, correlation_id, provider_id, model_id, cost_usd::text,
                input_tokens, output_tokens, recorded_at
         FROM runtimeos_budget_usage WHERE ${where}
         ORDER BY recorded_at DESC, request_id DESC LIMIT $10 OFFSET $11`,
        values,
      ),
      this.db.query<{ total: string | number }>(
        `SELECT COUNT(*)::text AS total FROM runtimeos_budget_usage WHERE ${where}`,
        values.slice(0, 9),
      ),
    ]);
    return {
      items: rows.rows.map((row) => ({
        organizationId: String(row.organization_id),
        workspaceId: row.workspace_id == null ? undefined : String(row.workspace_id),
        projectId: row.project_id == null ? undefined : String(row.project_id),
        userId: row.user_id == null ? undefined : String(row.user_id),
        applicationId: String(row.application_id),
        requestId: String(row.request_id),
        correlationId: row.correlation_id == null ? undefined : String(row.correlation_id),
        providerId: String(row.provider_id),
        modelId: String(row.model_id),
        costUsd: Number(row.cost_usd),
        inputTokens: Number(row.input_tokens ?? 0),
        outputTokens: Number(row.output_tokens ?? 0),
        recordedAt: new Date(String(row.recorded_at)).toISOString(),
      })),
      total: Number(count.rows[0]?.total ?? 0),
    };
  }

  async getUsageSummary(
    query: Omit<BudgetUsageQuery, "limit" | "offset">,
  ): Promise<BudgetUsageSummary> {
    const result = await this.db.query<Record<string, unknown>>(
      `SELECT COUNT(*)::text AS request_count,
              COALESCE(SUM(cost_usd),0)::text AS total_cost_usd,
              COALESCE(SUM(input_tokens),0)::text AS input_tokens,
              COALESCE(SUM(output_tokens),0)::text AS output_tokens,
              provider_id, model_id
       FROM runtimeos_budget_usage
       WHERE organization_id = $1
         AND workspace_key = COALESCE($2, '')
         AND ($3::text IS NULL OR project_id IS NOT DISTINCT FROM $3)
         AND ($4::text IS NULL OR user_id IS NOT DISTINCT FROM $4)
         AND ($5::text IS NULL OR application_id = $5)
         AND ($6::text IS NULL OR provider_id = $6)
         AND ($7::text IS NULL OR model_id = $7)
         AND ($8::timestamptz IS NULL OR recorded_at >= $8)
         AND ($9::timestamptz IS NULL OR recorded_at < $9)
       GROUP BY provider_id, model_id
       ORDER BY provider_id, model_id`,
      [
        query.tenant.organizationId,
        query.tenant.workspaceId ?? null,
        query.tenant.projectId ?? null,
        query.tenant.userId ?? null,
        query.applicationId ?? null,
        query.providerId ?? null,
        query.modelId ?? null,
        query.from ?? null,
        query.to ?? null,
      ],
    );
    const groups = result.rows.map((row) => ({
      providerId: String(row.provider_id),
      modelId: String(row.model_id),
      requestCount: Number(row.request_count),
      totalCostUsd: Number(row.total_cost_usd),
      inputTokens: Number(row.input_tokens),
      outputTokens: Number(row.output_tokens),
    }));
    return {
      requestCount: groups.reduce((sum, group) => sum + group.requestCount, 0),
      totalCostUsd: groups.reduce((sum, group) => sum + group.totalCostUsd, 0),
      inputTokens: groups.reduce((sum, group) => sum + group.inputTokens, 0),
      outputTokens: groups.reduce((sum, group) => sum + group.outputTokens, 0),
      byProviderModel: groups,
    };
  }
}
