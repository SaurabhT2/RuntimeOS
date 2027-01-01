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
  allowedModels: Array<{ providerId: string; modelId: string; aliases?: string[] }>;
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
    for (const rule of rules) {
      if (!rule.organizationId.trim())
        throw new Error("Model access rule requires organizationId.");
      if (rule.projectId && !rule.workspaceId)
        throw new Error("Project-scoped model access rule requires workspaceId.");
      if (rule.role && rule.principalId)
        throw new Error("Model access rule cannot target both role and principalId.");
      if (rule.principalType === "application" && rule.role)
        throw new Error("Application model access rules cannot target a human role.");
      if (!Array.isArray(rule.allowedModels))
        throw new Error("Model access rule allowedModels must be an array.");
      const seen = new Set<string>();
      for (const model of rule.allowedModels) {
        if (!model.providerId.trim() || !model.modelId.trim())
          throw new Error("Allowed model requires providerId and modelId.");
        const key = this.key(model.providerId, model.modelId);
        if (seen.has(key)) throw new Error("Duplicate model in model access rule.");
        seen.add(key);
        if (model.aliases?.some((alias) => !alias.trim()))
          throw new Error("Model access aliases must be non-empty strings.");
        if (new Set(model.aliases ?? []).size !== (model.aliases ?? []).length)
          throw new Error("Duplicate model alias in model access rule.");
      }
    }
  }

  isModelAllowed(
    principal: ModelAccessPrincipal,
    model: Pick<ModelDescriptor, "providerId" | "modelId">,
    requestedAlias?: string,
  ): boolean {
    const applicable = this.rules.filter(
      (rule) =>
        rule.principalType === principal.principalType &&
        this.scopeContains(rule, principal.tenant) &&
        (!rule.role || rule.role === principal.role) &&
        (!rule.principalId || rule.principalId === principal.principalId),
    );
    const baselines = applicable.filter((rule) => !rule.role && !rule.principalId);
    if (baselines.length === 0) return false;
    const key = this.key(model.providerId, model.modelId);
    const modelEntries = applicable.map((rule) =>
      rule.allowedModels.find(
        (candidate) => this.key(candidate.providerId, candidate.modelId) === key,
      ),
    );
    if (modelEntries.some((entry) => !entry)) return false;
    if (requestedAlias !== undefined)
      return modelEntries.every((entry) => entry?.aliases?.includes(requestedAlias) === true);
    return true;
  }

  private scopeContains(
    rule: Pick<ModelAccessRule, "organizationId" | "workspaceId" | "projectId">,
    tenant: ModelAccessPrincipal["tenant"],
  ): boolean {
    if (rule.organizationId !== tenant.organizationId) return false;
    if (rule.workspaceId && rule.workspaceId !== tenant.workspaceId) return false;
    if (rule.projectId && rule.projectId !== tenant.projectId) return false;
    return true;
  }

  private key(providerId: string, modelId: string): string {
    return providerId + String.fromCharCode(0) + modelId;
  }
}
