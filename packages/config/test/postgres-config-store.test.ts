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
    expect(() => createStore(query, "gateway", 249)).toThrow(RangeError);
    expect(() => createStore(query, "gateway", 1.5)).toThrow(RangeError);
  });

  it("uses the configured key in its source id", () => {
    expect(createStore(vi.fn(), "payments").id).toBe("postgres-config:payments");
  });

  it("rejects missing actor or change summary before querying", async () => {
    const query = vi.fn();
    const store = createStore(query);
    await expect(
      store.createVersion({
        payload: DEFAULT_GATEWAY_CONFIG,
        actor: " ",
        changeSummary: "approved",
      }),
    ).rejects.toThrow(/actor and change summary are required/);
    await expect(
      store.createVersion({
        payload: DEFAULT_GATEWAY_CONFIG,
        actor: "operator",
        changeSummary: " ",
      }),
    ).rejects.toThrow(/actor and change summary are required/);
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects invalid candidate configurations", async () => {
    const query = vi.fn();
    await expect(
      createStore(query).createVersion({
        payload: {},
        actor: "operator",
        changeSummary: "invalid candidate",
      }),
    ).rejects.toThrow(/failed validation/);
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects an insert that returns no version", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    await expect(
      createStore(query).createVersion({
        payload: DEFAULT_GATEWAY_CONFIG,
        actor: "operator",
        changeSummary: "approved rollout",
      }),
    ).rejects.toThrow(/returned no version/);
  });

  it("activates a version atomically", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ version: "4" }] });
    await expect(
      createStore(query).activate("4", { actor: "operator-1", changeSummary: "approved rollout" }),
    ).resolves.toBeUndefined();
    expect(String(query.mock.calls[0]?.[0])).toContain("runtimeos_activate_config_version");
    expect(query.mock.calls[0]?.[1]).toEqual([
      "gateway",
      "4",
      "operator-1",
      "approved rollout",
      "activate",
    ]);
  });

  it("rejects activation of an unknown version", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    await expect(
      createStore(query).activate("99", { actor: "operator-1", changeSummary: "invalid target" }),
    ).rejects.toThrow(/does not exist/);
  });

  it("records rollback as an audited activation of a prior version", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ version: "3" }] });
    await expect(
      createStore(query).rollback("3", {
        actor: "operator-2",
        changeSummary: "revert unsafe rollout",
      }),
    ).resolves.toBeUndefined();
    expect(String(query.mock.calls[0]?.[0])).toContain("runtimeos_activate_config_version");
    expect(query.mock.calls[0]?.[1]).toEqual([
      "gateway",
      "3",
      "operator-2",
      "revert unsafe rollout",
      "rollback",
    ]);
  });

  it("requires an actor and summary for activation", async () => {
    const query = vi.fn();
    await expect(
      createStore(query).activate("1", { actor: " ", changeSummary: "x" }),
    ).rejects.toThrow(/actor and change summary are required/);
    expect(query).not.toHaveBeenCalled();
  });

  it("reads the activation audit trail", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          event_id: "9",
          event_type: "rollback",
          actor: "operator",
          change_summary: "rollback",
          from_version: "8",
          to_version: "4",
          created_at: "2027-01-01T00:00:00.000Z",
        },
      ],
    });
    await expect(createStore(query).listEvents()).resolves.toMatchObject([
      { id: "9", event: "rollback", actor: "operator", fromVersion: "8", toVersion: "4" },
    ]);
  });

  it("reads only the active durable version", async () => {
    const payload = { enabled: true };
    const query = vi.fn().mockResolvedValue({ rows: [{ payload }] });
    await expect(createStore(query).read()).resolves.toEqual(payload);
    expect(String(query.mock.calls[0]?.[0])).toContain("runtimeos_config_heads");
  });

  it("rejects reads when no active durable configuration exists", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    await expect(createStore(query, "payments").read()).rejects.toThrow(
      /No active durable configuration exists for payments/,
    );
  });

  it("returns the current version or null when no version is active", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ version: "8" }] })
      .mockResolvedValueOnce({ rows: [] });
    const store = createStore(query);
    await expect(store.currentVersion()).resolves.toBe("8");
    await expect(store.currentVersion()).resolves.toBeNull();
  });

  it("lists versions and normalizes Date timestamps", async () => {
    const createdAt = new Date("2026-12-31T00:00:00.000Z");
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          version: "8",
          payload: DEFAULT_GATEWAY_CONFIG,
          active: true,
          actor: "operator",
          change_summary: "activate",
          created_at: createdAt,
        },
        {
          version: "7",
          payload: { previous: true },
          active: false,
          actor: "system",
          change_summary: "initial",
          created_at: "2026-12-30T00:00:00.000Z",
        },
      ],
    });
    await expect(createStore(query, "gateway").listVersions(2)).resolves.toEqual([
      {
        version: "8",
        config: DEFAULT_GATEWAY_CONFIG,
        active: true,
        actor: "operator",
        changeSummary: "activate",
        createdAt: "2026-12-31T00:00:00.000Z",
      },
      {
        version: "7",
        config: { previous: true },
        active: false,
        actor: "system",
        changeSummary: "initial",
        createdAt: "2026-12-30T00:00:00.000Z",
      },
    ]);
    expect(query.mock.calls[0]?.[1]).toEqual(["gateway", 2]);
  });

  it("validates version list limits", async () => {
    const query = vi.fn();
    const store = createStore(query);
    await expect(store.listVersions(0)).rejects.toThrow(RangeError);
    await expect(store.listVersions(501)).rejects.toThrow(RangeError);
    await expect(store.listVersions(1.5)).rejects.toThrow(RangeError);
    expect(query).not.toHaveBeenCalled();
  });

  it("notifies when the active version changes and stops polling on cleanup", async () => {
    vi.useFakeTimers();
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ version: "1" }] })
      .mockResolvedValueOnce({ rows: [{ version: "2" }] })
      .mockResolvedValue({ rows: [{ version: "2" }] });
    const onChange = vi.fn();
    const store = createStore(query, "gateway", 250);
    const stop = store.watch(onChange);

    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(250);
    expect(onChange).toHaveBeenCalledTimes(1);

    stop();
    await vi.advanceTimersByTimeAsync(500);
    expect(query).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("does not notify on the first poll or when the version is unchanged", async () => {
    vi.useFakeTimers();
    const query = vi.fn().mockResolvedValue({ rows: [{ version: "1" }] });
    const onChange = vi.fn();
    const stop = createStore(query, "gateway", 250).watch(onChange);
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(500);
    expect(onChange).not.toHaveBeenCalled();
    stop();
  });

  it("keeps polling after transient version lookup failures", async () => {
    vi.useFakeTimers();
    const query = vi
      .fn()
      .mockRejectedValueOnce(new Error("initial lookup unavailable"))
      .mockRejectedValueOnce(new Error("poll unavailable"))
      .mockResolvedValue({ rows: [{ version: "3" }] });
    const onChange = vi.fn();
    const stop = createStore(query, "gateway", 250).watch(onChange);
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(250);
    await vi.advanceTimersByTimeAsync(250);
    expect(query).toHaveBeenCalledTimes(3);
    expect(onChange).not.toHaveBeenCalled();
    stop();
  });
});
