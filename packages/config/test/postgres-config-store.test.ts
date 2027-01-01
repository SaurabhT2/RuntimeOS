import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PostgresVersionedConfigStore,
  type ConfigSqlExecutor,
} from "../src/postgres-config-store.js";
import { DEFAULT_GATEWAY_CONFIG } from "../src/schema.js";

function createStore(
  query: ReturnType<typeof vi.fn>,
  configKey?: string,
  pollIntervalMs?: number,
): PostgresVersionedConfigStore {
  return new PostgresVersionedConfigStore(
    { query } as unknown as ConfigSqlExecutor,
    configKey,
    pollIntervalMs,
  );
}

describe("PostgresVersionedConfigStore", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("creates immutable config versions with actor and summary", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ version: "4" }] });
    const store = createStore(query);
    await expect(
      store.createVersion({
        payload: DEFAULT_GATEWAY_CONFIG,
        actor: "operator-1",
        changeSummary: "approved rollout",
      }),
    ).resolves.toBe("4");
    expect(String(query.mock.calls[0]?.[0])).toContain("INSERT INTO runtimeos_config_versions");
    expect(query.mock.calls[0]?.[1]).toEqual([
      "gateway",
      JSON.stringify(DEFAULT_GATEWAY_CONFIG),
      "operator-1",
      "approved rollout",
    ]);
  });

  it("rejects blank config keys and invalid polling intervals", () => {
    const query = vi.fn();
    expect(() => createStore(query, "   ")).toThrow(/non-empty config key/);
    expect(() => createStore(query, "ga¶»§q«^