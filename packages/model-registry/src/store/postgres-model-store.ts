import { modelDescriptorSchema, type ModelDescriptor, type ModelKey } from "../model-descriptor.js";
import type { ModelStore } from "./model-store.js";

/** Minimal structural subset of node-postgres Pool/Client. The host supplies
 * the driver so this package does not couple the domain to a vendor. */
export interface PostgreSqlQueryResult<Row> {
  rows: Row[];
  rowCount?: number | null;
}
export interface PostgreSqlExecutor {
  query<Row = Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<PostgreSqlQueryResult<Row>>;
}

/** Durable PostgreSQL implementation of ModelStore.
 * Requires migration 001_model_registry.sql to be applied before use. */
export class PostgresModelStore implements ModelStore {
  constructor(private readonly db: PostgreSqlExecutor) {}

  async get(key: ModelKey): Promise<ModelDescriptor | null> {
    const result = await this.db.query<{ descriptor: unknown }>(
      "SELECT descriptor FROM runtimeos_model_registry WHERE provider_id = $1 AND model_id = $2",
      [key.providerId, key.modelId],
    );
    const row = result.rows[0];
    return row ? modelDescriptorSchema.parse(row.descriptor) : null;
  }

  async upsert(descriptor: ModelDescriptor): Promise<void> {
    const validated = modelDescriptorSchema.parse(descriptor);
    await this.db.query(
      `INSERT INTO runtimeos_model_registry (provider_id, model_id, descriptor, revision, updated_at)
       VALUES ($1, $2, $3::jsonb, 1, now())
       ON CONFLICT (provider_id, model_id)
       DO UPDATE SET descriptor = EXCLUDED.descriptor,
                     revision = runtimeos_model_registry.revision + 1,
                     updated_at = now()`,
      [validated.providerId, validated.modelId, JSON.stringify(validated)],
    );
  }

  async list(): Promise<ModelDescriptor[]> {
    const result = await this.db.query<{ descriptor: unknown }>(
      "SELECT descriptor FROM runtimeos_model_registry ORDER BY provider_id, model_id",
    );
    return result.rows.map((row) => modelDescriptorSchema.parse(row.descriptor));
  }

  async delete(key: ModelKey): Promise<boolean> {
    const result = await this.db.query(
      "DELETE FROM runtimeos_model_registry WHERE provider_id = $1 AND model_id = $2",
      [key.providerId, key.modelId],
    );
    return (result.rowCount ?? 0) > 0;
  }
}
