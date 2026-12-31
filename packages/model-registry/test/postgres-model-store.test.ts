import { describe, expect, it, vi } from "vitest";
import { PostgresModelStore, type PostgreSqlExecutor } from "../src/store/postgres-model-store.js";
import { SEED_MODELS } from "../src/seed-data.js";

describe("PostgresModelStore", () => {
  it("validates and persists model descriptors with a versioned upsert", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 1 });
    const store = new PostgresModelStore({ query } as unknown as PostgreSqlExecutor);
    await store.upsert(SEED_MODELS[0]!);
    expect(query).toHaveBeenCalledOnce();
    expect(String(query.mock.calls[0]?.[0])).toContain(
      "revision = runtimeos_model_registry.revision + 1",
    );
    expect(query.mock.calls[0]?.[1]?.[0]).toBe(SEED_MODELS[0]!.providerId);
  });

  it("returns validated descriptors and uses composite identity", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ descriptor: SEED_MODELS[0] }] });
    const store = new PostgresModelStore({ query } as unknown as PostgreSqlExecutor);
    await expect(
      store.get({ providerId: SEED_MODELS[0]!.providerId, modelId: SEED_MODELS[0]!.modelId }),
    ).resolves.toEqual(SEED_MODELS[0]);
  });

  it("returns null when a model key is not found", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const store = new PostgresModelStore({ query } as unknown as PostgreSqlExecutor);
    await expect(
      store.get({ providerId: "missing-provider", modelId: "missing-model" }),
    ).resolves.toBeNull();
  });

  it("lists and validates every persisted descriptor", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: SEED_MODELS.slice(0, 2).map((descriptor) => ({ descriptor })),
    });
    const store = new PostgresModelStore({ query } as unknown as PostgreSqlExecutor);
    await expect(store.list()).resolves.toEqual(SEED_MODELS.slice(0, 2));
    expect(String(query.mock.calls[0]?.[0])).toContain("ORDER BY provider_id, model_id");
  });

  it("returns an empty list when the registry has no rows", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const store = new PostgresModelStore({ query } as unknown as PostgreSqlExecutor);
    await expect(store.list()).resolves.toEqual([]);
  });

  it("returns true when delete removes a row", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 1 });
    const store = new PostgresModelStore({ query } as unknown as PostgreSqlExecutor);
    await expect(store.delete({ providerId: "p", modelId: "m" })).resolves.toBe(true);
  });

  it("treats a null delete rowCount as no deletion", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: null });
    const store = new PostgresModelStore({ query } as unknown as PostgreSqlExecutor);
    await expect(store.delete({ providerId: "p", modelId: "m" })).resolves.toBe(false);
  });

  it("reports delete outcome from rowCount", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    const store = new PostgresModelStore({ query } as unknown as PostgreSqlExecutor);
    await expect(store.delete({ providerId: "p", modelId: "m" })).resolves.toBe(false);
  });
});
