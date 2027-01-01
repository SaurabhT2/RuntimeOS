import { describe, expect, it } from "vitest";
import { DefaultModelRegistry } from "../src/registry.js";
import { InMemoryModelStore } from "../src/store/model-store.js";
import { SEED_MODELS } from "../src/seed-data.js";
import type { ModelDescriptor } from "../src/model-descriptor.js";

function registry(
  seed: ModelDescriptor[] = SEED_MODELS,
  cacheTtlMs = 30_000,
): DefaultModelRegistry {
  return new DefaultModelRegistry({ seed, cacheTtlMs });
}

describe("DefaultModelRegistry â€” queryModels filtering", () => {
  it("returns every enabled model with an empty filter", async () => {
    const reg = registry();
    const results = await reg.queryModels({});
    expect(results).toHaveLength(SEED_MODELS.filter((model) => model.availability.enabled).length);
  });

  it("filters by providerId", async () => {
    const reg = registry();
    const results = await reg.queryModels({ providerId: "groq" });
    expect(results.every((m) => m.providerId === "groq")).toBe(true);
    expect(results.length).toBeGreaterThan(0);
  });

  it("filters by modelClass", async () => {
    const reg = registry();
    const results = await reg.queryModels({ modelClass: "fast-extraction" });
    expect(results.every((m) => m.modelClass === "fast-extraction")).toBe(true);
    expect(results).toHaveLength(2); // groq + nvidia-nim per seed data
  });

  it("excludes availability.enabled === false models by default", async () => {
    const disabled: ModelDescriptor = {
      ...SEED_MODELS[0]!,
 ¶»§q«^