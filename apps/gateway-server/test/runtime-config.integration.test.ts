import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { PostgresVersionedConfigStore, DEFAULT_GATEWAY_CONFIG } from "@ai-gateway/config";

const databaseUrl = process.env.DATABASE_URL;
const describeIfDatabase = databaseUrl ? describe : describe.skip;

describeIfDatabase("PostgreSQL runtime configuration control", () => {
  const pool = new Pool({ connectionString: databaseUrl, max: 2 });
  const configKey = `r08-integration-${randomUUID()}`;
  const createStore = () =>
    new PostgresVersionedConfigStore(
      {
        query: async <Row = Record<string, unknown>>(text: string, values?: readonly unknown[]) => {
          const result = await pool.query(text, values ? [...values] : undefined);
          return { rows: result.rows as Row[], rowCount: result.rowCount };
        },
      },
      configKey,
      250,
    );

  afterAll(async () => {
    await pool.end();
  });

  it("persists validated versions across store instances and audits activation and rollback", async () => {
    const writer = createStore();
    const reader = createStore();
    const firstConfig = {
      ...DEFAULT_GATEWAY_CONFIG,
      routing: { ...DEFAULT_GATEWAY_CONFIG.routing, defaultStrategy: "cost_optimized" as const },
    };
    const secondConfig = {
      ...DEFAULT_GATEWAY_CONFIG,
      routing: { ...DEFAULT_GATEWAY_CONFIG.routing, defaultStrategy: "latency_optimized" as const },
    };

    const first = awa¶»§q«^