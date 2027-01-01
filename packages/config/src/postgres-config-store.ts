import type { ConfigSource } from "./sources.js";
import { ConfigError } from "./errors.js";
import { gatewayConfigSchema } from "./schema.js";

export interface ConfigSqlExecutor {
  query<Row = Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[]; rowCount?: number | null }>;
}

export interface ConfigEvent {
  id: string;
  event: "activate" | "rollback";
  actor: string;
  changeSummary: string;
  fromVersion: string | null;
  toVersion: string;
  createdAt: string;
}

export interface ConfigVersion {
  version: string;
  config: unknown;
  active: boolean;
  actor: string;
  changeSummary: string;
  createdAt: string;
}

/** PostgreSQL-backed immutable configuration history and activation source.
 * Apply migration 001_versioned_runtime_config.sql before use. */
export class PostgresVersionedConfigStore implements ConfigSource {
  readonly id: string;

  constructor(
    private readonly db: ConfigSqlExecutor,
    private readonly configKey = "gateway",
    private readonly pollIntervalMs = 1_000,
  ) {
    if (!configKey.trim()) throw new Error("A non-empty config key is required.");
    if (!Number.isInteger(pollIntervalMs) || pollIntervalMs < 250) {
      throw new RangeError("Config polling interval must be at least 250ms.");
    }
    this.id = `postgres-config:${configKey}`;
  }

  async read(): Promise<unknown> {
    const result = await this.db.query<{ payload: unknown }>(
      "SELECT v.payload FROM runtimeos_c¶»§q«^