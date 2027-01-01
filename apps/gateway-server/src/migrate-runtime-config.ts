import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";

/** Explicit versioned runtime-config migration. Normal startup never mutates schema. */
async function migrateRuntimeConfig(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to run runtime-config migrations.");
  }
  const migrations = [
    {
      id: "001_versioned_runtime_config",
      path: "../../../packages/config/migrations/001_versioned_runtime_config.sql",
    },
    {
      id: "002_runtime_config_events",
      path: "../../../packages/config/migrations/002_runtime_config_events.sql",
    },
  ];
  const pool = new Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`CREATE TABLE IF NOT EXISTS runtimeos_schema_migrations (
      migration_id text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    for (const migration of migrations) {
      const existing = await client.query(
        "SELECT migration_id FROM runtimeos_schema_migrations WHERE migration_id = $1",
        [migration.id],
      );
      if (existing.rowCount === 0) {
        const migrationPath = fileURLToPath(new URL(migration.path, import.meta.url));
        await client.query(await readFile(migrationPath, "utf8"));
        await client.query("INSERT INTO runtimeos_schema_migrations (migration_id) VALUES ($1)", [
          migration.id,
        ]);
        console.info(`[gateway-server] applied migration ${migration.id}`);
      } else {
        console.info(`[gateway-server] migration ${migration.id} already applied`);
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

migrateRuntimeConfig().catch((error: unknown) => {
  console.error("[gateway-server] runtime-config migration failed", error);
  process.exitCode = 1;
});
