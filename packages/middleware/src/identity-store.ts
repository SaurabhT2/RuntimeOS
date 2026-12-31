import { createHmac, randomBytes, randomUUID } from "node:crypto";

export type PrincipalType = "user" | "application";
export type PrincipalRole = "org_admin" | "workspace_admin" | "member";
export interface PrincipalGrant {
  grantId: string;
  role?: PrincipalRole;
  permission?: string;
  organizationId: string;
  workspaceId?: string;
  projectId?: string;
  expiresAt?: string;
}
export interface PrincipalRecord {
  principalId: string;
  principalType: PrincipalType;
  displayName: string;
  enabled: boolean;
  grants: PrincipalGrant[];
}
export interface IdentitySqlExecutor {
  query<Row = Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[]; rowCount?: number | null }>;
}
export interface CreatePrincipalInput {
  principalType: PrincipalType;
  displayName: string;
}
export interface GrantPrincipalInput {
  principalId: string;
  organizationId: string;
  role?: PrincipalRole;
  permission?: string;
  workspaceId?: string;
  projectId?: string;
  expiresAt?: string;
}

/** Durable principal/key/grant lifecycle. Raw gateway keys are returned once
 * at issue time; only HMAC verifiers are persisted. */
export class PostgresIdentityStore {
  constructor(
    private readonly db: IdentitySqlExecutor,
    private readonly pepper: string,
  ) {
    if (Buffer.byteLength(pepper, "utf8") < 32) {
      throw new Error("Gateway credential pepper must contain at least 32 bytes.");
    }
  }

  async createPrincipal(input: CreatePrincipalInput): Promise<string> {
    const result = await this.db.query<{ principal_id: string }>(
      `INSERT INTO runtimeos_principals (principal_type, display_name)
       VALUES ($1, $2) RETURNING principal_id::text`,
      [input.principalType, input.displayName],
    );
    const id = result.rows[0]?.principal_id;
    if (!id) throw new Error("Principal insert returned no identifier.");
    return id;
  }

  async grant(input: GrantPrincipalInput): Promise<string> {
    if (Boolean(input.role) === Boolean(input.permission)) {
      throw new Error("A principal grant must specify exactly one role or permission.");
    }
    if (!input.organizationId.trim()) throw new Error("Grant organization scope is required.");
    const result = await this.db.query<{ grant_id: string }>(
      `INSERT INTO runtimeos_principal_grants
        (principal_id, role, permission, organization_id, workspace_id, project_id, expires_at)
       SELECT $1::uuid, $2, $3, $4, $5, $6, $7::timestamptz
       WHERE EXISTS (SELECT 1 FROM runtimeos_principals WHERE principal_id = $1::uuid AND enabled = true)
       RETURNING grant_id::text`,
      [
        input.principalId,
        input.role ?? null,
        input.permission ?? null,
        input.organizationId,
        input.workspaceId ?? null,
        input.projectId ?? null,
        input.expiresAt ?? null,
      ],
    );
    const id = result.rows[0]?.grant_id;
    if (!id) throw new Error("Grant could not be created for the principal.");
    return id;
  }

  async issueKey(input: {
    principalId: string;
    audience: string;
    expiresAt?: string;
  }): Promise<{ apiKey: string; keyId: string }> {
    if (!input.audience.trim()) throw new Error("Gateway key audience is required.");
    const keyId = randomUUID();
    const secret = randomBytes(32).toString("base64url");
    const apiKey = `rtos_${keyId}.${secret}`;
    const verifier = this.verifier(secret);
    const result = await this.db.query<{ key_id: string }>(
      `INSERT INTO runtimeos_gateway_keys (key_id, principal_id, verifier, audience, expires_at)
       SELECT $1::uuid, $2::uuid, $3, $4, $5::timestamptz
       WHERE EXISTS (SELECT 1 FROM runtimeos_principals WHERE principal_id = $2::uuid AND enabled = true)
       RETURNING key_id::text`,
      [keyId, input.principalId, verifier, input.audience, input.expiresAt ?? null],
    );
    if (!result.rows[0]) throw new Error("Gateway key could not be issued for the principal.");
    return { apiKey, keyId };
  }

  async authenticate(apiKey: string, audience: string): Promise<PrincipalRecord | null> {
    const parsed = /^rtos_([0-9a-f-]{36})\.([A-Za-z0-9_-]{40,})$/.exec(apiKey);
    if (!parsed) return null;
    const [, keyId, secret] = parsed;
    const verifier = this.verifier(secret!);
    const result = await this.db.query<{
      principal_id: string;
      principal_type: PrincipalType;
      display_name: string;
      enabled: boolean;
    }>(
      `SELECT p.principal_id::text, p.principal_type, p.display_name, p.enabled
       FROM runtimeos_gateway_keys k
       JOIN runtimeos_principals p ON p.principal_id = k.principal_id
       WHERE k.key_id = $1::uuid AND k.verifier = $2 AND k.audience = $3
         AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > now())
         AND p.enabled = true`,
      [keyId, verifier, audience],
    );
    const principal = result.rows[0];
    if (!principal) return null;
    await this.db.query(
      "UPDATE runtimeos_gateway_keys SET last_used_at = now() WHERE key_id = $1::uuid",
      [keyId],
    );
    const grants = await this.db.query<{
      grant_id: string;
      role: PrincipalRole | null;
      permission: string | null;
      organization_id: string;
      workspace_id: string | null;
      project_id: string | null;
      expires_at: Date | string | null;
    }>(
      `SELECT grant_id::text, role, permission, organization_id, workspace_id, project_id, expires_at
       FROM runtimeos_principal_grants
       WHERE principal_id = $1::uuid AND (expires_at IS NULL OR expires_at > now())`,
      [principal.principal_id],
    );
    return {
      principalId: principal.principal_id,
      principalType: principal.principal_type,
      displayName: principal.display_name,
      enabled: principal.enabled,
      grants: grants.rows.map((g) => ({
        grantId: g.grant_id,
        role: g.role ?? undefined,
        permission: g.permission ?? undefined,
        organizationId: g.organization_id,
        workspaceId: g.workspace_id ?? undefined,
        projectId: g.project_id ?? undefined,
        expiresAt:
          g.expires_at instanceof Date ? g.expires_at.toISOString() : (g.expires_at ?? undefined),
      })),
    };
  }

  async revokeKey(keyId: string, revokedBy: string): Promise<boolean> {
    const result = await this.db.query(
      `UPDATE runtimeos_gateway_keys SET revoked_at = now(), revoked_by = $2
       WHERE key_id = $1::uuid AND revoked_at IS NULL`,
      [keyId, revokedBy],
    );
    return (result.rowCount ?? 0) === 1;
  }

  async setPrincipalEnabled(principalId: string, enabled: boolean): Promise<boolean> {
    const result = await this.db.query(
      "UPDATE runtimeos_principals SET enabled = $2, updated_at = now() WHERE principal_id = $1::uuid",
      [principalId, enabled],
    );
    return (result.rowCount ?? 0) === 1;
  }

  private verifier(secret: string): string {
    return createHmac("sha256", this.pepper).update(secret, "utf8").digest("hex");
  }
}
