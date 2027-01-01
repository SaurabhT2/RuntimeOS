import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";

/** Explicit migration entrypoint. Normal gateway startup never mutates schema. */
async function migrateBudgetLedger(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to run budget-ledger migrations.");
  }
  const migrationId = "001_budget_usage_ledger";
  const migrationPath = fileURLToPath(
    new URL(
      "../../../packages/budget-governance/migrations/001_budget_usage_ledger.sql",
      import.meta.url,
    ),
  );
  const migrationSql = await readFile(migrationPath, "utf8");
  const pool = new Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`CREATE TABLE IF NOT EXISTS runtimeos_schema_migrations (
      migration_id text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const existing = await client.query(
      "SELECT migration_id FROM runtimeos_schema_migrations WHERE migration_id = $1",
      [migrationId],
    );
    if (existing.rowCount === 0) {
      await client.query(migrationSql);
      await client.query("INSERT INTO runtimeos_schema_migrations (migration_id) VALUES ($1)", [
        migrationId,
      ]);
      console.info(`[gateway-server] applied migration ${migrationId}`);
    } else {
      console.info(`[gateway-server] migration ${migrationId} already applied`);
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

migrateBudgetLedger().catch((error: unknown) => {
  console.error("[gateway-server] budget-ledger migration failed", error);
  process.exitCode = 1;
});
