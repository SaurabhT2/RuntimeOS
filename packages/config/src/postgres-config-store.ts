import type { ConfigSource } from "./sources.js";
import { ConfigError } from "./errors.js";
import { gatewayConfigSchema } from "./schema.js";

export interface ConfigSqlExecutor {
  query<Row = Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[]; rowCount?: number | null }>;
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
      "SELECT v.payload FROM runtimeos_config_heads h JOIN runtimeos_config_versions v ON v.version = h.active_version WHERE h.config_key = $1",
      [this.configKey],
    );
    if (!result.rows[0]) {
      throw new ConfigError(
        `No active durable configuration exists for ${this.configKey}.`,
      );
    }
    return result.rows[0].payload;
  }

  async createVersion(input: {
    payload: unknown;
    actor: string;
    changeSummary: string;
  }): Promise<string> {
    if (!input.actor.trim() || !input.changeSummary.trim()) {
      throw new Error("Config version actor and change summary are required.");
    }
    const parsed = gatewayConfigSchema.safeParse(input.payload);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => issue.message).join("; ");
      throw new ConfigError(
        `Candidate configuration failed validation: ${issues}`,
      );
    }
    const result = await this.db.query<{ version: string }>(
      `INSERT INTO runtimeos_config_versions
        (config_key, payload, actor, change_summary)
       VALUES ($1, $2::jsonb, $3, $4)
       RETURNING version::text`,
      [
        this.configKey,
        JSON.stringify(parsed.data),
        input.actor,
        input.changeSummary,
      ],
    );
    const version = result.rows[0]?.version;
    if (!version) throw new Error("Config version insert returned no version.");
    return version;
  }

  async activate(version: string): Promise<void> {
    const result = await this.db.query<{ version: string }>(
      `INSERT INTO runtimeos_config_heads (config_key, active_version)
       SELECT $1, $2::bigint
       WHERE EXISTS (
         SELECT 1 FROM runtimeos_config_versions
         WHERE config_key = $1 AND version = $2::bigint
       )
       ON CONFLICT (config_key)
       DO UPDATE SET active_version = EXCLUDED.active_version
       RETURNING active_version::text AS version`,
      [this.configKey, version],
    );
    if (result.rows.length === 0) {
      throw new ConfigError(
        `Configuration version ${version} does not exist for ${this.configKey}.`,
      );
    }
  }

  async currentVersion(): Promise<string | null> {
    const result = await this.db.query<{ version: string }>(
      "SELECT v.version::text FROM runtimeos_config_heads h JOIN runtimeos_config_versions v ON v.version = h.active_version WHERE h.config_key = $1",
      [this.configKey],
    );
    return result.rows[0]?.version ?? null;
  }

  async listVersions(limit = 50): Promise<ConfigVersion[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new RangeError("Config version limit must be between 1 and 500.");
    }
    const result = await this.db.query<{
      version: string;
      payload: unknown;
      active: boolean;
      actor: string;
      change_summary: string;
      created_at: Date | string;
    }>(
      `SELECT v.version::text, v.payload, (h.active_version = v.version) AS active,
              v.actor, v.change_summary, v.created_at
       FROM runtimeos_config_versions v
       LEFT JOIN runtimeos_config_heads h ON h.config_key = v.config_key
       WHERE v.config_key = $1 ORDER BY v.version DESC LIMIT $2`,
      [this.configKey, limit],
    );
    return result.rows.map((row) => ({
      version: row.version,
      config: row.payload,
      active: row.active,
      actor: row.actor,
      changeSummary: row.change_summary,
      createdAt:
        row.created_at instanceof Date
          ? row.created_at.toISOString()
          : row.created_at,
    }));
  }

  watch(onChange: () => void): () => void {
    let lastVersion: string | null | undefined;
    let checking = false;
    const timer = setInterval(() => {
      if (checking) return;
      checking = true;
      void this.currentVersion()
        .then((version) => {
          if (lastVersion !== undefined && version !== lastVersion) onChange();
          lastVersion = version;
        })
        .catch(() => {
          // Keep the last-known version; ConfigSource consumers retain their
          // last-known-good validated configuration on read failures.
        })
        .finally(() => {
          checking = false;
        });
    }, this.pollIntervalMs);
    timer.unref?.();
    void this.currentVersion()
      .then((version) => {
        lastVersion = version;
      })
      .catch(() => {});
    return () => clearInterval(timer);
  }
}
