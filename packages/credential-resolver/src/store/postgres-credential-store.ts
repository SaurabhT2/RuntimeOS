import type { CredentialScope } from "@ai-gateway/config";
import type { TenantContext } from "../types.js";
import type { CredentialRow, RotatableCredentialStore } from "./credential-store.js";

/** Structural node-postgres-compatible executor; supplied by the host. */
export interface CredentialPostgreSqlExecutor {
  query<Row = Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[]; rowCount?: number | null }>;
}

/** PostgreSQL implementation; encryptedKey must already be ciphertext. */
export class PostgresCredentialStore implements RotatableCredentialStore {
  constructor(private readonly db: CredentialPostgreSqlExecutor) {}

  async put(input: Omit<CredentialRow, "rowId" | "createdAt">): Promise<CredentialRow> {
    const scopeValue = scopeValueFor(input.scope, input.tenant);
    if (!scopeValue) {
      throw new RangeError(
        `Cannot store a "${input.scope}" credential without a non-empty tenant scope.`,
      );
    }
    const result = await this.db.query<DbCredentialRow>(
      `INSERT INTO runtimeos_credentials
        (scope, provider, scope_value, tenant_key, tenant, encrypted_key)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)
       ON CONFLICT (scope, provider, scope_value, tenant_key)
       DO UPDATE SET tenant = EXCLUDED.tenant,
                     encrypted_key = EXCLUDED.encrypted_key,
                     updated_at = now()
       RETURNING row_id, scope, provider, tenant, encrypted_key, created_at`,
      [
        input.scope,
        input.provider,
        scopeValue,
        tenantKey(input.tenant),
        JSON.stringify(input.tenant),
        input.encryptedKey,
      ],
    );
    return mapRow(requiredRow(result.rows[0]));
  }

  async getById(rowId: string): Promise<CredentialRow | null> {
    const result = await this.db.query<DbCredentialRow>(
      `SELECT row_id, scope, provider, tenant, encrypted_key, created_at
       FROM runtimeos_credentials WHERE row_id = $1`,
      [rowId],
    );
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async findByScope(
    scope: CredentialScope,
    provider: string,
    tenant: TenantContext,
  ): Promise<CredentialRow | null> {
    const scopeValue = scopeValueFor(scope, tenant);
    if (!scopeValue) return null;
    const result = await this.db.query<DbCredentialRow>(
      `SELECT row_id, scope, provider, tenant, encrypted_key, created_at
       FROM runtimeos_credentials
       WHERE scope = $1 AND provider = $2 AND scope_value = $3
         AND tenant_key = $4
       LIMIT 1`,
      [scope, provider, scopeValue, tenantKey(tenant)],
    );
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async compareAndSwapEncryptedKey(
    rowId: string,
    expectedEncryptedKey: string,
    nextEncryptedKey: string,
  ): Promise<boolean> {
    const result = await this.db.query(
      `UPDATE runtimeos_credentials SET encrypted_key = $3, updated_at = now()
       WHERE row_id = $1 AND encrypted_key = $2`,
      [rowId, expectedEncryptedKey, nextEncryptedKey],
    );
    return (result.rowCount ?? 0) === 1;
  }

  async delete(rowId: string): Promise<boolean> {
    const result = await this.db.query("DELETE FROM runtimeos_credentials WHERE row_id = $1", [
      rowId,
    ]);
    return (result.rowCount ?? 0) === 1;
  }
}

interface DbCredentialRow {
  row_id: string;
  scope: CredentialScope;
  provider: string;
  tenant: TenantContext;
  encrypted_key: string;
  created_at: Date | string;
}
function requiredRow(row: DbCredentialRow | undefined): DbCredentialRow {
  if (!row) throw new Error("PostgreSQL credential insert returned no row.");
  return row;
}
function mapRow(row: DbCredentialRow): CredentialRow {
  return {
    rowId: row.row_id,
    scope: row.scope,
    provider: row.provider,
    tenant: row.tenant,
    encryptedKey: row.encrypted_key,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}
function scopeValueFor(scope: CredentialScope, tenant: TenantContext): string | null {
  if (scope === "platform") return "platform";
  const value =
    scope === "user"
      ? tenant.userId
      : scope === "project"
        ? tenant.projectId
        : scope === "workspace"
          ? tenant.workspaceId
          : tenant.organizationId;
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function tenantKey(tenant: TenantContext): string {
  return JSON.stringify({
    organizationId: tenant.organizationId,
    workspaceId: tenant.workspaceId ?? null,
    projectId: tenant.projectId ?? null,
    userId: tenant.userId ?? null,
  });
}
