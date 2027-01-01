import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import {
  DEFAULT_GATEWAY_CONFIG,
  PostgresVersionedConfigStore,
} from "@ai-gateway/config";

const databaseUrl = process.env.DATABASE_URL;
const describeIfDatabase = databaseUrl ? describe : describe.skip;

describeIfDatabase("PostgreSQL runtime configuration control", () => {
  const pool = new Pool({ connectionString: databaseUrl, max: 2 });
  const createStore = (configKey: string) =>
    new PostgresVersionedConfigStore(
      {
        query: async <Row = Record<string, unknown>>(
          text: string,
          values?: readonly unknown[],
        ) => {
          const result = await pool.query(
            text,
            values ? [...values] : undefined,
          );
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
    const configKey = `r08-integration-${randomUUID()}`;
    const writer = createStore(configKey);
    const reader = createStore(configKey);
    const firstConfig = {
      ...DEFAULT_GATEWAY_CONFIG,
      routing: {
        ...DEFAULT_GATEWAY_CONFIG.routing,
        defaultStrategy: "cost_optimized" as const,
      },
    };
    const secondConfig = {
      ...DEFAULT_GATEWAY_CONFIG,
      routing: {
        ...DEFAULT_GATEWAY_CONFIG.routing,
        defaultStrategy: "latency_optimized" as const,
      },
    };

    const first = await writer.createVersion({
      payload: firstConfig,
      actor: "r08-ci",
      changeSummary: "initial safe configuration",
    });
    await writer.activate(first, {
      actor: "r08-ci",
      changeSummary: "activate baseline",
    });
    expect(await reader.currentVersion()).toBe(first);
    expect(await reader.read()).toEqual(firstConfig);

    const second = await writer.createVersion({
      payload: secondConfig,
      actor: "r08-ci",
      changeSummary: "candidate routing change",
    });
    await writer.activate(second, {
      actor: "r08-ci",
      changeSummary: "activate candidate",
    });
    expect(await reader.read()).toEqual(secondConfig);

    await writer.rollback(first, {
      actor: "r08-ci",
      changeSummary: "rollback candidate after observation",
    });
    expect(await reader.currentVersion()).toBe(first);
    expect(await reader.read()).toEqual(firstConfig);

    const events = await reader.listEvents();
    expect(events.map((event) => event.event)).toEqual([
      "rollback",
      "activate",
      "activate",
    ]);
    expect(events[0]).toMatchObject({
      actor: "r08-ci",
      fromVersion: second,
      toVersion: first,
    });
    await expect(
      pool.query(
        "UPDATE runtimeos_config_events SET change_summary = 'tampered' WHERE config_key = $1",
        [configKey],
      ),
    ).rejects.toThrow(/runtime configuration history is immutable/);
    await expect(
      pool.query(
        "DELETE FROM runtimeos_config_versions WHERE config_key = $1",
        [configKey],
      ),
    ).rejects.toThrow(/runtime configuration history is immutable/);
  });

  it("rejects invalid configuration before persisting a version", async () => {
    const configKey = `r08-invalid-integration-${randomUUID()}`;
    const store = createStore(configKey);
    await expect(
      store.createVersion({
        payload: { routing: { defaultStrategy: "unknown" } },
        actor: "r08-ci",
        changeSummary: "invalid",
      }),
    ).rejects.toThrow(/failed validation/);
    expect(await store.listVersions()).toEqual([]);
  });
});
