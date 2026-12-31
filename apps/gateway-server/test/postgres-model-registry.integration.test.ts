import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SEED_MODELS } from "@ai-gateway/model-registry";

const databaseUrl = process.env.DATABASE_URL;

const workerSource = `
import { Pool } from "pg";
import { PostgresModelStore } from "@ai-gateway/model-registry";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const store = new PostgresModelStore({
  query: async (text, values) => {
    const result = await pool.query(text, values ? [...values] : undefined);
    return { rows: result.rows, rowCount: result.rowCount };
  },
});

try {
  const descriptor = JSON.parse(process.env.MODEL_DESCRIPTOR ?? "null");
  const key = {
    providerId: process.env.MODEL_PROVIDER_ID,
    modelId: process.env.MODEL_ID,
  };
  if (process.env.OPERATION === "write") {
    await store.upsert(descriptor);
  } else if (process.env.OPERATION === "read") {
    const found = await store.get(key);
    process.stdout.write(JSON.stringify(found));
  } else if (process.env.OPERATION === "delete") {
    await store.delete(key);
  } else {
    throw new Error("Unknown worker operation");
  }
} finally {
  await pool.end();
}
`;

describe.skipIf(!databaseUrl)("PostgreSQL model registry process persistence", () => {
  it("retains a model written by one process after that process exits", () => {
    const descriptor = {
      ...SEED_MODELS[0]!,
      providerId: `integration-${process.pid}`,
      modelId: `restart-${Date.now()}`,
    };
    const env = {
      ...process.env,
      MODEL_DESCRIPTOR: JSON.stringify(descriptor),
      MODEL_PROVIDER_ID: descriptor.providerId,
      MODEL_ID: descriptor.modelId,
    };
    const cwd = fileURLToPath(new URL("../", import.meta.url));
    const runWorker = (operation: "write" | "read" | "delete") =>
      spawnSync(process.execPath, ["--input-type=module", "-e", workerSource], {
        cwd,
        encoding: "utf8",
        timeout: 30_000,
        env: { ...env, OPERATION: operation },
      });

    const write = runWorker("write");
    expect(write.status, write.stderr).toBe(0);

    // This is a separate Node process with a fresh connection pool.
    const read = runWorker("read");
    expect(read.status, read.stderr).toBe(0);
    expect(JSON.parse(read.stdout)).toEqual(descriptor);

    const cleanup = runWorker("delete");
    expect(cleanup.status, cleanup.stderr).toBe(0);
  });
});
