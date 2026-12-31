import { describe, expect, it, vi } from "vitest";
import { PostgresCredentialStore } from "../src/store/postgres-credential-store.js";
import type { CredentialPostgreSqlExecutor } from "../src/store/postgres-credential-store.js";

describe("PostgresCredentialStore", () => {
  it("writes ciphertext with scope and tenant predicates", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          row_id: "00000000-0000-4000-8000-000000000001",
          scope: "organization",
          provider: "groq",
          tenant: { organizationId: "org-a" },
          encrypted_key: "ciphertext",
          created_at: "2026-12-30T00:00:00.000Z",
        },
      ],
    });
    const store = new PostgresCredentialStore({ query } as unknown as CredentialPostgreSqlExecutor);
    const row = await store.put({
      scope: "organization",
      provider: "groq",
      tenant: { organizationId: "org-a" },
      encryptedKey: "ciphertext",
    });
    expect(row.encryptedKey).toBe("ciphertext");
    expect(query.mock.calls[0]?.[1]).toContain("org-a");
  });

  it("rejects missing scope identity before issuing SQL", async () => {
    const query = vi.fn();
    const store = new PostgresCredentialStore({ query } as unknown as CredentialPostgreSqlExecutor);
    await expect(
      store.put({
        scope: "workspace",
        provider: "groq",
        tenant: { organizationId: "org-a" },
        encryptedKey: "ciphertext",
      }),
    ).rejects.toThrow(/non-empty tenant scope/);
    expect(query).not.toHaveBeenCalled();
  });

  it("uses compare-and-swap for rotation", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 1 });
    const store = new PostgresCredentialStore({ query } as unknown as CredentialPostgreSqlExecutor);
    await expect(store.compareAndSwapEncryptedKey("row", "old", "new")).resolves.toBe(true);
    expect(String(query.mock.calls[0]?.[0])).toContain("encrypted_key = $2");
  });
});
