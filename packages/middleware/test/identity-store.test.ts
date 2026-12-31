import { describe, expect, it, vi } from "vitest";
import { PostgresIdentityStore, type IdentitySqlExecutor } from "../src/identity-store.js";

describe("PostgresIdentityStore", () => {
  it("issues a one-time API key and persists only its HMAC verifier", async () => {
    const query = vi
      .fn()
      .mockResolvedValue({ rows: [{ key_id: "00000000-0000-4000-8000-000000000001" }] });
    const store = new PostgresIdentityStore(
      { query } as unknown as IdentitySqlExecutor,
      "p".repeat(32),
    );
    const issued = await store.issueKey({
      principalId: "00000000-0000-4000-8000-000000000002",
      audience: "runtimeos",
    });
    expect(issued.apiKey).toContain(issued.keyId);
    expect(String(query.mock.calls[0]?.[0])).toContain("verifier");
    expect(String(query.mock.calls[0]?.[1]?.[2])).not.toContain(issued.apiKey);
  });

  it("rejects a grant that attempts to combine a role and permission", async () => {
    const query = vi.fn();
    const store = new PostgresIdentityStore(
      { query } as unknown as IdentitySqlExecutor,
      "p".repeat(32),
    );
    await expect(
      store.grant({
        principalId: "00000000-0000-4000-8000-000000000001",
        organizationId: "org-a",
        role: "member",
        permission: "inference.execute",
      }),
    ).rejects.toThrow(/exactly one/);
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects short peppers", () => {
    expect(
      () =>
        new PostgresIdentityStore({ query: vi.fn() } as unknown as IdentitySqlExecutor, "short"),
    ).toThrow(/at least 32 bytes/);
  });
});
