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

async function createApplication(): Promise<{ principalId: string; organizationId: string }> {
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
  return { principalId, organizationId };
}

async function cleanup(principalId: string): Promise<void> {
  await pool.query("DELETE FROM runtimeos_gateway_keys WHERE principal_id = $1::uuid"¶»§q«^