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

export interface AuthenticatedPrincipalRecord extends PrincipalRecord {
  /** Stable non-secret identifier of the credential used for this authentication. */
  keyId: string;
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
    const displayName = input.displayName.trim();
    if (!displayName) throw new Error("Principal display name is required.");
    if (input.principalType !== "user" && input.principalType !== "application") {
      throw new Error("Principal type must be user or application.");
    }
    const result = await this.db.query<{ principal_id: string }>(
      `INSERT INTO runtimeos_principals (principal_type, display_name)
       VALUES ($1, $2) RETURNING principal_id::text`,
      [input.principalType, displayName],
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
    if (input.projectId && !input.workspaceId) {
      throw new Error("A project-scoped grant must include its workspace scope.");
    }
    if (input.permission !== undefined && !/^[a-z][a-z0-9_.:-]{1,127}$/.test(input.permission)) {
      throw new Error("Principal permission must be a valid namespaced action.");
    }
    if (input.expiresAt && !Number.isFinite(Date.parse(input.expiresAt))) {
      throw new Error("Grant expiry must be a valid timestamp.");
    }
    const result = await this.db.query<{ grant_id: string }>(
      `INSERT INTO runtimeos_principal_grants
        (principal_id, role, permission, organization_id, workspace_id, project_id, expires_at)
       SELECT $1::uuid, $2::text, $3::text, $4::text, $5::text, $6::text, $7::timestamptz
       WHERE EXISTS (
         SELECT 1 FROM runtimeos_principals
         WHERE principal_id = $1::uuid AND enabled = true
           AND (principal_type = 'user' OR ($2::text IS NULL AND $3::text IS NOT NULL))
       )
       RETURNING grant_id::text`,
      [
        input.principalId,
        input.role ?? null,
        input.permission ?? null,
        input.organizationId.trim(),
        input.workspaceId?.trim() || null,
        input.projectId?.trim() || null,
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
    if (input.expiresAt) {
      const expiry = Date.parse(input.expiresAt);
      if (!Number.isFinite(expiry) || expiry <= Date.now()) {
        throw new Error("Gateway key expiry must be a valid future timestamp.");
      }
    }
    const keyId = randomUUID();
    const secret = randomBytes(32).toString("base64url");
    const apiKey = `rtos_${keyId}.${secret}`;
    const verifier = this.verifier(secret);
    const result = await this.db.query<{ key_id: string }>(
      `INSERT INTO runtimeos_gateway_keys (key_id, principal_id, verifier, audience, expires_at)
       SELECT $1::uuid, $2::uuid, $3, $4, $5::timestamptz
       WHERE EXISTS (SELECT 1 FROM runtimeos_principals WHERE principal_id = $2::uuid AND enabled = true)
       RETURNING key_id::text`,
      [keyId, input.principalId, verifier, input.audience.trim(), input.expiresAt ?? null],
    );
    if (!result.rows[0]) throw new Error("Gateway key could not be issued for the principal.");
    return { apiKey, keyId };
  }

  async authenticate(
    apiKey: string,
    audience: string,
  ): Promise<AuthenticatedPrincipalRecord | null> {
    const parsed = /^rtos_([0-9a-f-]{36})\.([A-Za-z0-9_-]{40,})$/.exec(apiKey);
    if (!parsed || !audience.trim()) return null;
    const [, keyId, secret] = parsed;
    const verifier = this.verifier(secret!);
    const result = await this.db.query<{
      key_id: string;
      principal_id: string;
      principal_type: PrincipalType;
      display_name: string;
      enabled: boolean;
    }>(
      `SELECT k.key_id::text, p.principal_id::text, p.principal_type, p.display_name, p.enabled
       FROM runtimeos_gateway_keys k
       JOIN runtimeos_principals p ON p.principal_id = k.principal_id
       WHERE k.key_id = $1::uuid AND k.verifier = $2 AND k.audience = $3
         AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > now())
         AND p.enabled = true`,
      [keyId, verifier, audience.trim()],
    );
    const principal = result.rows[0];
    if (!principal) return null;
    await this.db.query(
      "UPDATE runtimeos_gateway_keys SET last_used_at = now() WHERE key_id = $1::uuid AND revoked_at IS NULL",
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
       WHERE principal_id = $1::uuid AND revoked_at IS NULL
         AND (expires_at IS NULL OR expires_at > now())`,
      [principal.principal_id],
    );
    return {
      keyId: principal.key_id,
      principalId: principal.principal_id,
      principalType: principal.principal_type,
      displayName: principal.display_name,
      enabled: principal.enabled,
      grants: grants.rows.map((grant) => ({
        grantId: grant.grant_id,
        role: grant.role ?? undefined,
        permission: grant.permission ?? undefined,
        organizationId: grant.organization_id,
        workspaceId: grant.workspace_id ?? undefined,
        projectId: grant.project_id ?? undefined,
        expiresAt:
          grant.expires_at instanceof Date
            ? grant.expires_at.toISOString()
            : (grant.expires_at ?? undefined),
      })),
    };
  }

  async revokeKey(keyId: string, revokedBy: string): Promise<boolean> {
    if (!revokedBy.trim()) throw new Error("Key revocation actor is required.");
    const result = await this.db.query(
      `UPDATE runtimeos_gateway_keys SET revoked_at = now(), revoked_by = $2
       WHERE key_id = $1::uuid AND revoked_at IS NULL`,
      [keyId, revokedBy.trim()],
    );
    return (result.rowCount ?? 0) === 1;
  }

  async revokeGrant(grantId: string, revokedBy: string): Promise<boolean> {
    if (!revokedBy.trim()) throw new Error("Grant revocation actor is required.");
    const result = await this.db.query(
      `UPDATE runtimeos_principal_grants SET revoked_at = now(), revoked_by = $2
       WHERE grant_id = $1::uuid AND revoked_at IS NULL`,
      [grantId, revokedBy.trim()],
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
