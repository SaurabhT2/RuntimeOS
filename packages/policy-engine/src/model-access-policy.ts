import type { ModelDescriptor } from "@ai-gateway/model-registry";

export type ModelAccessPrincipalType = "user" | "application";
export type ModelAccessRole = "org_admin" | "workspace_admin" | "member";

export interface ModelAccessRule {
  organizationId: string;
  workspaceId?: string;
  projectId?: string;
  principalType: ModelAccessPrincipalType;
  /** Omit for the tenant-wide baseline; otherwise match this role or principal. */
  role?: ModelAccessRole;
  principalId?: string;
  allowedModels: Array<{
    providerId: string;
    modelId: string;
    /** Aliases are independently granted; allowing a model ID does not allow every alias. */
    aliases?: string[];
  }>;
}

export interface ModelAccessPrincipal {
  principalId: string;
  principalType: ModelAccessPrincipalType;
  role?: ModelAccessRole;
  tenant: { organizationId: string; workspaceId?: string; projectId?: string };
}

export interface ModelAccessPolicyProvider {
  isModelAllowed(
    principal: ModelAccessPrincipal,
    model: Pick<ModelDescriptor, "providerId" | "modelId">,
    requestedAlias?: string,
  ): boolean;
}

/**
 * Static, validated policy set. Applicable tenant, role and principal rules
 * are intersected: a narrower grant can restrict, never widen, the tenant
 * baseline. Missing tenant baseline is default-deny.
 */
export class StaticModelAccessPolicyProvider implements ModelAccessPolicyProvider {
  constructor(private readonly rules: readonly ModelAccessRule[]) {
    for (const rule of rul¶»§q«^