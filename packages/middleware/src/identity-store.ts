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
  ) {¶»§q«^