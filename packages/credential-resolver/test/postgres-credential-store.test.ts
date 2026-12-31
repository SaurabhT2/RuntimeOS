import { describe, expect, it, vi } from "vitest";
import { PostgresCredentialStore } from "../src/store/postgres-credential-store.js";
import type { CredentialPostgreSqlExecutor } from "../src/store/postgres-credential-store.js";

const row = {
  row_id: "00000000-0000-4000-8000-000000000001",
  scope: "organization" as const,
  provider: "groq",
  tenant: { organizationId: "org-a" },
  encrypted_key: "ciphertext",
  created_at: "2026-12-30T00:00:00.000Z",
};

function createStore(query: ReturnType<typeof vi.fn>) {
  return new PostgresCredentialStore({ query } as unknown as CredentialPostgreSqlExecutor);
}

describe("PostgresCredentialStore", () => {
  it("writes ciphertext with scope and tenant predicates", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [row] });
    const store = createStore(query);
    const result = await store.put({
      scope: "organization",
      provider: "groq",
      tenant: { organizationId: "org-a" },
      encryptedKey: "ciphertext",
    });
    expect(result.encryptedKey).toBe("ciphertext");
    expect(query.mock.calls[0]?.[1]).toContain("org-a");
    expect(query.mock.calls[0]?.[1]).toContain(
      '{"organizationId":"org-a","workspaceId":null,"projectId":null,"userId":null}',
    );
  });

  it("rejects missing scope identity before issuing SQL", async () => {
    const query = vi.fn();
    const store = createStore(query);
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

  it("rejects an insert that returns no row", async () => {
    const store = createStore(vi.fn().mockResolvedValue({ rows: [] }));
    await expect(
      store.put({
        scope: "platform",
        provider: "groq",
        tenant: {},
        encryptedKey: "ciphertext",
      }),
    ).rejects.toThrow(/returned no row/);
  });

  it("maps Date timestamps to ISO strings", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{ ...row, created_at: new Date("2026-12-30T00:00:00.000Z") }],
    });
    const result = await createStore(query).put({
      scope: "organization",
      provider: "groq",
      tenant: { organizationId: "org-a" },
      encryptedKey: "ciphertext",
    });
    expect(result.createdAt).toBe("2026-12-30T00:00:00.000Z");
  });

  it("gets a credential by id and maps the returned row", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [row] });
    await expect(createStore(query).getById(row.row_id)).resolves.toMatchObject({
      rowId: row.row_id,
      encryptedKey: "ciphertext",
    });
    expect(query.mock.calls[0]?.[1]).toEqual([row.row_id]);
  });

  it("returns null when an id is not found", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    await expect(createStore(query).getById("missing")).resolves.toBeNull();
  });

  it("finds a credential by scope and tenant", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [row] });
    await expect(
      createStore(query).findByScope("organization", "groq", { organizationId: "org-a" }),
    ).resolves.toMatchObject({ encryptedKey: "ciphertext" });
    expect(query.mock.calls[0]?.[1]).toEqual([
      "organization",
      "groq",
      "org-a",
      '{"organizationId":"org-a","workspaceId":null,"projectId":null,"userId":null}',
    ]);
  });

  it("does not query when the requested scope identity is missing", async () => {
    const query = vi.fn();
    await expect(
      createStore(query).findByScope("workspace", "groq", { organizationId: "org-a" }),
    ).resolves.toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it("returns null when a scoped lookup has no row", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    await expect(
      createStore(query).findByScope("organization", "groq", { organizationId: "org-a" }),
    ).resolves.toBeNull();
  });

  it("uses compare-and-swap for rotation", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 1 });
    await expect(createStore(query).compareAndSwapEncryptedKey("row", "old", "new")).resolves.toBe(
      true,
    );
    expect(String(query.mock.calls[0]?.[0])).toContain("encrypted_key = $2");
  });

  it("returns false when compare-and-swap finds no matching row", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    await expect(createStore(query).compareAndSwapEncryptedKey("row", "old", "new")).resolves.toBe(
      false,
    );
  });

  it("treats a null compare-and-swap rowCount as no update", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: null });
    await expect(createStore(query).compareAndSwapEncryptedKey("row", "old", "new")).resolves.toBe(
      false,
    );
  });

  it("writes expiry metadata and scopes active lookup to non-revoked, non-expired rows", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [row] });
    const store = createStore(query);
    await store.put({
      scope: "organization",
      provider: "groq",
      tenant: { organizationId: "org-a" },
      encryptedKey: "ciphertext",
      expiresAt: "2030-01-01T00:00:00.000Z",
    });
    expect(String(query.mock.calls[0]?.[0])).toContain("runtimeos.runtimeos_credentials");
    expect(query.mock.calls[0]?.[1]?.[6]).toBe("2030-01-01T00:00:00.000Z");

    await store.findByScope("organization", "groq", { organizationId: "org-a" });
    expect(String(query.mock.calls[1]?.[0])).toContain("revoked_at IS NULL");
    expect(String(query.mock.calls[1]?.[0])).toContain("expires_at > now()");
  });

  it("revokes a credential with an actor and preserves the row", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 1 });
    const store = createStore(query);
    await expect(store.revoke("row", "operator-1")).resolves.toBe(true);
    expect(String(query.mock.calls[0]?.[0])).toContain("revoked_at = now()");
    expect(query.mock.calls[0]?.[1]).toEqual(["row", "operator-1"]);
  });

  it("does not rotate revoked or expired credentials", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    const store = createStore(query);
    await expect(store.compareAndSwapEncryptedKey("row", "old", "new")).resolves.toBe(false);
    expect(String(query.mock.calls[0]?.[0])).toContain("revoked_at IS NULL");
    expect(String(query.mock.calls[0]?.[0])).toContain("expires_at > now()");
  });

  it("deletes an existing credential", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 1 });
    await expect(createStore(query).delete("row")).resolves.toBe(true);
    expect(query.mock.calls[0]?.[1]).toEqual(["row"]);
  });

  it("returns false when deleting a missing credential", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    await expect(createStore(query).delete("missing")).resolves.toBe(false);
  });
});
