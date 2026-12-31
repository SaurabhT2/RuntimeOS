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
    expect(() => new PostgresIdentityStore({ query: vi.fn() }, "é".repeat(15))).toThrow(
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
      createStore(query).createPrincipal({ principalType: "user", displayName: "No id" }),
    ).rejects.toThrow(/no identifier/);
  });

  it("rejects grants with both or neither role and permission", async () => {
    const query = vi.fn();
    const store = createStore(query);
    await expect(
      store.grant({
        principalId,
        organizationId: "org-a",
        role: "member",
        permission: "inference.execute",
      }),
    ).rejects.toThrow(/exactly one/);
    await expect(store.grant({ principalId, organizationId: "org-a" })).rejects.toThrow(
      /exactly one/,
    );
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects an empty organization scope before querying", async () => {
    const query = vi.fn();
    await expect(
      createStore(query).grant({ principalId, organizationId: "  ", role: "member" }),
    ).rejects.toThrow(/organization scope is required/);
    expect(query).not.toHaveBeenCalled();
  });

  it("creates a role grant and normalizes optional values to SQL nulls", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ grant_id: "grant-1" }] });
    const id = await createStore(query).grant({
      principalId,
      organizationId: "org-a",
      role: "workspace_admin",
    });
    expect(id).toBe("grant-1");
    expect(query.mock.calls[0]?.[1]).toEqual([
      principalId,
      "workspace_admin",
      null,
      "org-a",
      null,
      null,
      null,
    ]);
  });

  it("creates a permission grant with workspace, project and expiry scope", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ grant_id: "grant-2" }] });
    const expiresAt = "2030-01-01T00:00:00.000Z";
    const id = await createStore(query).grant({
      principalId,
      organizationId: "org-a",
      permission: "inference.execute",
      workspaceId: "ws-a",
      projectId: "project-a",
      expiresAt,
    });
    expect(id).toBe("grant-2");
    expect(query.mock.calls[0]?.[1]).toEqual([
      principalId,
      null,
      "inference.execute",
      "org-a",
      "ws-a",
      "project-a",
      expiresAt,
    ]);
  });

  it("rejects a grant when the principal is missing or disabled", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    await expect(
      createStore(query).grant({ principalId, organizationId: "org-a", role: "member" }),
    ).rejects.toThrow(/could not be created/);
  });

  it("issues a one-time API key and persists only its HMAC verifier", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ key_id: keyId }] });
    const issued = await createStore(query).issueKey({ principalId, audience: "runtimeos" });
    expect(issued.apiKey).toContain(issued.keyId);
    expect(issued.apiKey).toMatch(/^rtos_[0-9a-f-]{36}\.[A-Za-z0-9_-]{40,}$/);
    expect(String(query.mock.calls[0]?.[0])).toContain("verifier");
    expect(String(query.mock.calls[0]?.[1]?.[2])).not.toContain(issued.apiKey);
    expect(String(query.mock.calls[0]?.[1]?.[2])).toMatch(/^[a-f0-9]{64}$/);
  });

  it("rejects an empty key audience without querying", async () => {
    const query = vi.fn();
    await expect(createStore(query).issueKey({ principalId, audience: " " })).rejects.toThrow(
      /audience is required/,
    );
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects key issuance when the principal is missing or disabled", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    await expect(
      createStore(query).issueKey({ principalId, audience: "runtimeos" }),
    ).rejects.toThrow(/could not be issued/);
  });

  it("rejects malformed keys without querying", async () => {
    const query = vi.fn();
    await expect(
      createStore(query).authenticate("not-a-runtimeos-key", "runtimeos"),
    ).resolves.toBeNull();
    await expect(
      createStore(query).authenticate("rtos_invalid.short", "runtimeos"),
    ).resolves.toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it("returns null when a validly shaped key does not match an active principal", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    await expect(
      createStore(query).authenticate(`rtos_${keyId}.${"s".repeat(43)}`, "runtimeos"),
    ).resolves.toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("authenticates a key, updates last-used, and maps active grants", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            key_id: keyId,
            principal_id: principalId,
            principal_type: "user",
            display_name: "Build agent",
            enabled: true,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          {
            grant_id: "grant-date",
            role: "workspace_admin",
            permission: null,
            organization_id: "org-a",
            workspace_id: "ws-a",
            project_id: null,
            expires_at: new Date("2030-01-01T00:00:00.000Z"),
          },
          {
            grant_id: "grant-string",
            role: null,
            permission: "inference.execute",
            organization_id: "org-a",
            workspace_id: null,
            project_id: "project-a",
            expires_at: "2031-01-01T00:00:00.000Z",
          },
          {
            grant_id: "grant-unbounded",
            role: null,
            permission: null,
            organization_id: "org-a",
            workspace_id: null,
            project_id: null,
            expires_at: null,
          },
        ],
      });
    const apiKey = `rtos_${keyId}.${"s".repeat(43)}`;
    const result = await createStore(query).authenticate(apiKey, "runtimeos");
    expect(result).toEqual({
      keyId,
      principalId,
      principalType: "user",
      displayName: "Build agent",
      enabled: true,
      grants: [
        {
          grantId: "grant-date",
          role: "workspace_admin",
          organizationId: "org-a",
          workspaceId: "ws-a",
          expiresAt: "2030-01-01T00:00:00.000Z",
        },
        {
          grantId: "grant-string",
          permission: "inference.execute",
          organizationId: "org-a",
          projectId: "project-a",
          expiresAt: "2031-01-01T00:00:00.000Z",
        },
        { grantId: "grant-unbounded", organizationId: "org-a" },
      ],
    });
    expect(query).toHaveBeenCalledTimes(3);
    expect(String(query.mock.calls[1]?.[0])).toContain("last_used_at");
    expect(String(query.mock.calls[2]?.[0])).toContain("runtimeos_principal_grants");
  });

  it("revokes an active key and reports when no row was changed", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [] });
    const store = createStore(query);
    await expect(store.revokeKey(keyId, "admin")).resolves.toBe(true);
    await expect(store.revokeKey(keyId, "admin")).resolves.toBe(false);
    await expect(store.revokeKey(keyId, "admin")).resolves.toBe(false);
  });

  it("enables or disables a principal and reports whether it existed", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [] });
    const store = createStore(query);
    await expect(store.setPrincipalEnabled(principalId, false)).resolves.toBe(true);
    await expect(store.setPrincipalEnabled(principalId, true)).resolves.toBe(false);
    await expect(store.setPrincipalEnabled(principalId, true)).resolves.toBe(false);
  });
});
