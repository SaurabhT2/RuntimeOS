import { describe, expect, it, vi } from "vitest";
import {
  PostgresVersionedConfigStore,
  type ConfigSqlExecutor,
} from "../src/postgres-config-store.js";
import { DEFAULT_GATEWAY_CONFIG } from "../src/schema.js";

describe("PostgresVersionedConfigStore", () => {
  it("creates immutable config versions with actor and summary", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ version: "4" }] });
    const store = new PostgresVersionedConfigStore({ query } as unknown as ConfigSqlExecutor);
    await expect(
      store.createVersion({
        payload: DEFAULT_GATEWAY_CONFIG,
        actor: "operator-1",
        changeSummary: "approved rollout",
      }),
    ).resolves.toBe("4");
    expect(String(query.mock.calls[0]?.[0])).toContain("INSERT INTO runtimeos_config_versions");
  });

  it("activates a version atomically and rejects an unknown version", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const store = new PostgresVersionedConfigStore({ query } as unknown as ConfigSqlExecutor);
    await expect(store.activate("99")).rejects.toThrow(/does not exist/);
    expect(String(query.mock.calls[0]?.[0])).toContain("EXISTS");
  });

  it("reads only the active durable version", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ payload: { enabled: true } }] });
    const store = new PostgresVersionedConfigStore({ query } as unknown as ConfigSqlExecutor);
    await expect(store.read()).resolves.toEqual({ enabled: true });
    expect(String(query.mock.calls[0]?.[0])).toContain("runtimeos_config_heads");
  });
});
