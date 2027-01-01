import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { AuthMiddleware, PostgresIdentityStore } from "@ai-gateway/middleware";

const databaseUrl = process.env.DATABASE_URL;
const describeWithPostgres = describe.skipIf(!databaseUrl);
const pepper = "r04-ci-identity-pepper-32-bytes-minimum";
let pool: Pool;
let storeA: PostgresIdentityStore;
let storeB: PostgresIdentityStore;

function createStore(): PostgresIdentityStore {
  return new PostgresIdentityStore(
    {
      query: async <Row = Record<string, unknown>>(text: string, values?: readonly unknown[]) => {
        const result = await pool.query(text, values ? [...values] : undefined);
        return { rows: result.rows as Row[], rowCount: result.rowCount };
      },
    },
    pepper,
  );
}

async function createApplication(
  options: { includeCredentialResolve?: boolean } = {},
): Promise<{ principalId: string; organizationId: string }> {
  const principalId = await storeA.createPrincipal({
    principalType: "application",
    displayName: `R-04 integration ${randomUUID()}`,
  });
  const organizationId = `r04-org-${randomUUID()}`;
  await storeA.grant({
    principalId,
    organizationId,
    workspaceId: "workspace-r04",
    projectId: "project-r04",
    permission: "inference.execute",
  });
  if (options.includeCredentialResolve) {
    await storeA.grant({
      principalId,
      organizationId,
      workspaceId: "workspace-r04",
      projectId: "project-r04",
      permission: "credential.resolve",
    });
  }
  return { principalId, organizationId };
}

async function cleanup(principalId: string): Promise<void> {
  await pool.query("DELETE FROM runtimeos_gateway_keys WHERE principal_id = $1::uuid", [
    principalId,
  ]);
  await pool.query("DELETE FROM runtimeos_principal_grants WHERE principal_id = $1::uuid", [
    principalId,
  ]);
  await pool.query("DELETE FROM runtimeos_principals WHERE principal_id = $1::uuid", [principalId]);
}

describeWithPostgres("PostgresIdentityStore integration (R-04)", () => {
  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl, max: 4 });
    await pool.query("SELECT principal_id FROM runtimeos_principals LIMIT 0");
    await pool.query("SELECT key_id FROM runtimeos_gateway_keys LIMIT 0");
    await pool.query("SELECT grant_id, revoked_at FROM runtimeos_principal_grants LIMIT 0");
    storeA = createStore();
    storeB = createStore();
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("persists immutable application identity, scoped grants and only a one-way key verifier", async () => {
    const { principalId, organizationId } = await createApplication({
      includeCredentialResolve: true,
    });
    try {
      const issued = await storeA.issueKey({
        principalId,
        audience: "runtimeos.gateway",
      });
      const authenticated = await storeB.authenticate(issued.apiKey, "runtimeos.gateway");
      expect(await storeB.authenticate(issued.apiKey, "another-audience")).toBeNull();
      expect(authenticated).toMatchObject({
        principalId,
        principalType: "application",
        keyId: issued.keyId,
        enabled: true,
        grants: [
          {
            organizationId,
            workspaceId: "workspace-r04",
            projectId: "project-r04",
            permission: "inference.execute",
          },
          {
            organizationId,
            workspaceId: "workspace-r04",
            projectId: "project-r04",
            permission: "credential.resolve",
          },
        ],
      });

      const authMiddleware = new AuthMiddleware({
        keys: [],
        telemetry: { recordMetric: () => undefined } as never,
        identityStore: storeB,
        audience: "runtimeos.gateway",
      });
      const authContext = await authMiddleware.authenticateAsync(issued.apiKey, {
        organizationId,
        workspaceId: "workspace-r04",
        projectId: "project-r04",
      });
      expect(authContext.principalId).toBe(principalId);
      expect(authContext.principalType).toBe("application");
      expect(authContext.permissions).toEqual(["inference.execute", "credential.resolve"]);
      expect(() =>
        authMiddleware.authorizeExecution(authContext, authContext.tenant),
      ).not.toThrow();

      const persisted = await pool.query<{ verifier: string; last_used_at: Date | null }>(
        "SELECT verifier, last_used_at FROM runtimeos_gateway_keys WHERE key_id = $1::uuid",
        [issued.keyId],
      );
      expect(persisted.rows[0]?.verifier).toMatch(/^[a-f0-9]{64}$/);
      expect(persisted.rows[0]?.verifier).not.toContain(issued.apiKey.split(".")[1]);
      expect(persisted.rows[0]?.last_used_at).toBeInstanceOf(Date);

      await expect(
        pool.query(
          "UPDATE runtimeos_principals SET principal_id = $2::uuid WHERE principal_id = $1::uuid",
          [principalId, randomUUID()],
        ),
      ).rejects.toThrow(/immutable/);
      await expect(storeA.grant({ principalId, organizationId, role: "member" })).rejects.toThrow(
        /could not be created/,
      );
    } finally {
      await cleanup(principalId);
    }
  });

  it("supports overlapping keys and makes revocation and principal disable visible across store instances", async () => {
    const { principalId } = await createApplication();
    try {
      const first = await storeA.issueKey({ principalId, audience: "runtimeos.gateway" });
      const second = await storeA.issueKey({ principalId, audience: "runtimeos.gateway" });
      expect(await storeB.authenticate(first.apiKey, "runtimeos.gateway")).not.toBeNull();
      expect(await storeB.authenticate(second.apiKey, "runtimeos.gateway")).not.toBeNull();

      expect(await storeA.revokeKey(first.keyId, "r04-integration-test")).toBe(true);
      expect(await storeB.authenticate(first.apiKey, "runtimeos.gateway")).toBeNull();
      expect(await storeB.authenticate(second.apiKey, "runtimeos.gateway")).not.toBeNull();

      expect(await storeA.setPrincipalEnabled(principalId, false)).toBe(true);
      expect(await storeB.authenticate(second.apiKey, "runtimeos.gateway")).toBeNull();
      expect(await storeA.setPrincipalEnabled(principalId, true)).toBe(true);
      expect(await storeB.authenticate(second.apiKey, "runtimeos.gateway")).not.toBeNull();
    } finally {
      await cleanup(principalId);
    }
  });

  it("removes revoked grants from authentication and rejects already-expired credentials", async () => {
    const { principalId } = await createApplication();
    try {
      const key = await storeA.issueKey({ principalId, audience: "runtimeos.gateway" });
      const grantRows = await pool.query<{ grant_id: string }>(
        "SELECT grant_id::text FROM runtimeos_principal_grants WHERE principal_id = $1::uuid AND revoked_at IS NULL",
        [principalId],
      );
      expect(grantRows.rows).toHaveLength(1);
      expect(await storeA.revokeGrant(grantRows.rows[0]!.grant_id, "r04-integration-test")).toBe(
        true,
      );
      expect((await storeB.authenticate(key.apiKey, "runtimeos.gateway"))?.grants).toHaveLength(0);
      const expiredGrantId = await storeA.grant({
        principalId,
        organizationId: `r04-expired-${randomUUID()}`,
        permission: "inference.execute",
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      });
      expect(expiredGrantId).toBeTruthy();
      expect((await storeB.authenticate(key.apiKey, "runtimeos.gateway"))?.grants).toHaveLength(0);
      await expect(
        storeA.issueKey({
          principalId,
          audience: "runtimeos.gateway",
          expiresAt: new Date(Date.now() - 60_000).toISOString(),
        }),
      ).rejects.toThrow(/future timestamp/);
      const expiringKey = await storeA.issueKey({ principalId, audience: "runtimeos.gateway" });
      await pool.query(
        "UPDATE runtimeos_gateway_keys SET expires_at = now() - interval '1 minute' WHERE key_id = $1::uuid",
        [expiringKey.keyId],
      );
      expect(await storeB.authenticate(expiringKey.apiKey, "runtimeos.gateway")).toBeNull();
    } finally {
      await cleanup(principalId);
    }
  });
});
