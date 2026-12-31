import { describe, expect, it, vi } from "vitest";
import { PostgresIdentityStore, type IdentitySqlExecutor } from "../src/identity-store.js";

const principalId = "00000000-0000-4000-8000-000000000002";
const keyId = "00000000-0000-4000-8000-000000000001";

function createStore(query: ReturnType<typeof vi.fn>) {
  return new PostgresIdentityStore({ query } as unknown as IdentitySqlExecutor, "p".repeat(32));
}

describe("PostgresIdentityStore", () => {
  it("rejects a pepper shorter than 32 UTF-8 bytes", () => {
    expect(() => new PostgresIdentityStore({ query: vi.fn() }, "short")).toThrow(
      /at least 32 bytes/,
    );
  });

  it("rejects a pepper whose character count hides a short UTF-8 byte length", () => {
    expect(() => new PostgresIdentityStore({ query: vi.fn() }, "Ã©".repeat(15))).toThrow(
      /at least 32 bytes/,
    );
  });

  it("creates a principal and returns its identifier", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ principal_id: principalId }] });
    const id = await createStore(query).createPrincipal({
      principalType: "application",
      displayName: "Build agent",
    });
    expect(id).toBe(principalId);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO runtimeos_principals"),
      ["application", "Build agent"],
    );
  });

  it("rejects a principal insert that returns no identifier", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    await expect(
  ¶»§q«^