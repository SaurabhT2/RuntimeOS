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
      `INSERT INTO runtimeos.runtimeos_credentials
        (scope, provider, scope_value, tenant_key, tenant, encrypted_key, expires_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
       ON CONFLICT (scope, provider, scope_value, tenant_key) WHERE revoked_at IS NULL
       DO UPDATE SET tenant = EXCLUDED.tenant,
                     encrypted_key = EXCLUDED.encrypted_key,
                     expires_at = EXCLUDED.expires_at,
                     updated_at = now()
       RETURNING row_id, scope, provider, tenant, encrypted_key, created_at,
                 expires_at, revoked_at, revoked_by`,
      [
        input.scope,
        input.provider,
        scopeValue,
        tenantKey(input.tenant),
        JSON.stringify(input.tenant),
        input.encryptedKey,
        input.expiresAt ?? null,
      ],
    );
    return mapRow(requiredRow(result.rows[0]));
  }

  async getById(rowId: string): Promise<CredentialRow | null> {
    const result = await this.db.query<DbCredentialRow>(
      `SELECT row_id, scope, provider, tenant, encrypted_key, created_at,
              expires_at, revoked_at, revoked_by
       FROM runtimeos.runtimeos_credentials WHERE row_id = $1`,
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
      `SELECT row_id, scope, provider, tenant, encrypted_key, created_at,
              expires_at, revoked_at, revoked_by
       FROM runtimeos.runtimeos_credentials
       WHERE scope = $1 AND provider = $2 AND scope_value = $3
         AND tenant_key = $4 AND revoked_at IS NULL
         AND (expires_at IS NULL OR expires_at > now())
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
      `UPDATE runtimeos.runtimeos_credentials
       SET encrypted_key = $3, updated_at = now()
       WHERE row_id = $1 AND encrypted_key = $2
         AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())`,
      [rowId, expectedEncryptedKey, nextEncryptedKey],
    );
    return (result.rowCount ?? 0) === 1;
  }

  async revoke(rowId: string, actor: string): Promise<boolean> {
    if (!actor.trim()) throw new RangeError("Revocation actor must be non-empty.");
    const result = await this.db.query(
      `UPDATE runtimeos.runtimeos_credentials
       SET revoked_at = now(), revoked_by = $2, updated_at = now()
       WHERE row_id = $1 AND revoked_at IS NULL`,
      [rowId, actor],
    );
    return (result.rowCount ?? 0) === 1;
  }

  async delete(rowId: string): Promise<boolean> {
    const result = await this.db.query(
      "DELETE FROM runtimeos.runtimeos_credentials WHERE row_id = $1",
      [rowId],
    );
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
  expires_at?: Date | string | null;
  revoked_at?: Date | string | null;
  revoked_by?: string | null;
}
function requiredRow(row: DbCredentialRow | undefined): DbCredentialRow {
  if (!row) throw new Error("PostgreSQL credential insert returned no row.");
  return row;
}
function mapTimestamp(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : value;
}
function mapRow(row: DbCredentialRow): CredentialRow {
  return {
    rowId: row.row_id,
    scope: row.scope,
    provider: row.provider,
    tenant: row.tenant,
    encryptedKey: row.encrypted_key,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    expiresAt: mapTimestamp(row.expires_at),
    revokedAt: mapTimestamp(row.revoked_at),
    revokedBy: row.revoked_by ?? null,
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
