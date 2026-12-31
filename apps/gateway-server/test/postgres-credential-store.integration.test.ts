import { spawnSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { describe, expect, it } from "vitest";
import {
  EnvelopeEncryptor,
  PostgresCredentialStore,
  type KeyEncryptionProvider,
  type KeyEncryptionProvider,
} from "@ai-gateway/gateway-runtime";

const databaseUrl = process.env.DATABASE_URL;
const wrappingKey = Buffer.alloc(32, 0x5a);

class IntegrationKeyProvider implements KeyEncryptionProvider {
  constructor(private readonly key: Buffer) {}

  async wrapKey(dataEncryptionKey: Uint8Array) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(dataEncryptionKey), cipher.final()]);
    return {
      wrappedKey: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]),
      keyId: "runtimeos-integration-kek",
      keyVersion: "1",
    };
  }

  async unwrapKey(input: { wrappedKey: Uint8Array; keyId: string; keyVersion: string }) {
    if (input.keyId !== "runtimeos-integration-kek" || input.keyVersion !== "1") {
      throw new Error("Unknown integration key version.");
    }
    const packed = Buffer.from(input.wrappedKey);
    const decipher = createDecipheriv("aes-256-gcm", this.key, packed.subarray(0, 12));
    decipher.setAuthTag(packed.subarray(12, 28));
    return Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]);
  }
}

const workerSource = `
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { Pool } from "pg";
import { EnvelopeEncryptor, PostgresCredentialStore } from "@ai-gateway/gateway-runtime";
const key = Buffer.from(process.env.TEST_WRAPPING_KEY, "base64");
const provider = {
  async wrapKey(dek) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const ciphertext = Buffer.concat([cipher.update(dek), cipher.final()]);
    return { wrappedKey: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]), keyId: "runtimeos-integration-kek", keyVersion: "1" };
  },
  async unwrapKey(input) {
    if (input.keyId !== "runtimeos-integration-kek" || input.keyVersion !== "1") throw new Error("Unknown integration key version.");
    const packed = Buffer.from(input.wrappedKey);
    const decipher = createDecipheriv("aes-256-gcm", key, packed.subarray(0, 12));
    decipher.setAuthTag(packed.subarray(12, 28));
    return Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]);
  },
};
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const store = new PostgresCredentialStore({
  query: async (text, values) => {
    const result = await pool.query(text, values ? [...values] : undefined);
    return { rows: result.rows, rowCount: result.rowCount };
  },
});
try {
  const encryptor = new EnvelopeEncryptor(provider);
  if (process.env.OPERATION === "write") {
    const encryptedKey = await encryptor.encrypt(process.env.TEST_SECRET);
    const row = await store.put({
      scope: "organization",
      provider: "groq",
      tenant: { organizationId: process.env.TEST_ORGANIZATION_ID },
      encryptedKey,
    });
    process.stdout.write(row.rowId);
  } else if (process.env.OPERATION === "read") {
    const row = await store.getById(process.env.TEST_ROW_ID);
    if (!row) throw new Error("Persisted credential row was not found.");
    process.stdout.write(JSON.stringify({ secret: await encryptor.decrypt(row.encryptedKey), row }));
  } else {
    throw new Error("Unknown integration worker operation.");
  }
} finally {
  await pool.end();
}
`;

describe.skipIf(!databaseUrl)("PostgreSQL credential store process persistence", () => {
  it("persists encrypted credentials across processes and enforces lifecycle and tenant isolation", async () => {
    const organizationId = `credential-it-${process.pid}-${Date.now()}`;
    const tenant = { organizationId };
    const secret = `integration-secret-${randomBytes(12).toString("hex")}`;
    const cwd = fileURLToPath(new URL("../", import.meta.url));
    const env = {
      ...process.env,
      TEST_WRAPPING_KEY: wrappingKey.toString("base64"),
      TEST_SECRET: secret,
      TEST_ORGANIZATION_ID: organizationId,
    };
    const runWorker = (operation: "write" | "read", rowId?: string) =>
      spawnSync(process.execPath, ["--input-type=module", "-e", workerSource], {
        cwd,
        encoding: "utf8",
        timeout: 30_000,
        env: { ...env, OPERATION: operation, TEST_ROW_ID: rowId ?? "" },
      });

    const write = runWorker("write");
    expect(write.status, write.stderr).toBe(0);
    const rowId = write.stdout.trim();
    expect(rowId).toMatch(/^[0-9a-f-]{36}$/i);

    const pool = new Pool({ connectionString: databaseUrl });
    const store = new PostgresCredentialStore({
      query: async <Row = Record<string, unknown>>(text: string, values?: readonly unknown[]) => {
        const result = await pool.query(text, values ? [...values] : undefined);
        return { rows: result.rows as Row[], rowCount: result.rowCount };
      },
    });
    try {
      const row = await store.getById(rowId);
      expect(row).not.toBeNull();
      expect(row?.encryptedKey).not.toContain(secret);
      expect(await store.findByScope("organization", "groq", tenant)).toMatchObject({ rowId });
      expect(
        await store.findByScope("organization", "groq", {
          organizationId: `${organizationId}-other`,
        }),
      ).toBeNull();

      const read = runWorker("read", rowId);
      expect(read.status, read.stderr).toBe(0);
      expect(JSON.parse(read.stdout)).toMatchObject({ secret, row: { rowId } });

      const encryptor = new EnvelopeEncryptor(new IntegrationKeyProvider(wrappingKey));
      const rotatedCiphertext = await encryptor.encrypt("rotated-integration-secret");
      expect(
        await store.compareAndSwapEncryptedKey(rowId, row!.encryptedKey, rotatedCiphertext),
      ).toBe(true);
      expect(
        await store.compareAndSwapEncryptedKey(rowId, row!.encryptedKey, "stale-ciphertext"),
      ).toBe(false);

      const expired = await store.put({
        scope: "organization",
        provider: "groq",
        tenant: { organizationId: `${organizationId}-expired` },
        encryptedKey: rotatedCiphertext,
        expiresAt: "2020-01-01T00:00:00.000Z",
      });
      expect(await store.findByScope("organization", "groq", expired.tenant)).toBeNull();

      expect(await store.revoke(rowId, "integration-operator")).toBe(true);
      expect(await store.findByScope("organization", "groq", tenant)).toBeNull();
      await expect(store.getById(rowId)).resolves.toMatchObject({
        revokedAt: expect.any(String),
        revokedBy: "integration-operator",
      });
    } finally {
      await store.delete(rowId);
      await pool.end();
    }
  });
});
