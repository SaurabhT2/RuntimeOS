import { GatewayError } from "@ai-gateway/core-contracts";
import type { AuthContext, Role, TenantContext } from "./types.js";

export const AUTHORIZATION_ACTIONS = [
  "inference.execute",
  "execution.read_own",
  "usage.read_own",
  "usage.read_organization",
  "usage.read_workspace",
  "policy.manage_organization",
  "policy.manage_workspace",
  "project.manage",
  "gateway_key.manage_organization",
  "gateway_key.manage_workspace",
  "credential.resolve",
  "credential.manage_organization",
  "credential.manage_workspace",
  "credential.manage",
  "audit.read_organization",
  "audit.read_workspace",
  "principal.manage",
] as const;
export type AuthorizationAction = (typeof AUTHORIZATION_ACTIONS)[number];
export type ResourceType =
  | "inference"
  | "execution"
  | "usage"
  | "organization_policy"
  | "workspace_policy"
  | "project"
  | "organization_gateway_key"
  | "workspace_gateway_key"
  | "credential"
  | "organization_audit"
  | "workspace_audit"
  | "principal";

export interface AuthorizationRequest {
  action: string;
  resourceType: ResourceType;
  tenant: TenantContext;
  /** Principal that owns a user-scoped record. Required for *_own actions. */
  ownerPrincipalId?: string;
}

interface ActionDefinition {
  resourceType: ResourceType;
  /** An organization/workspace grant may apply to a descendant resource. */
  inheritable: boolean;
  roles: Partial<Record<Role, "organization" | "workspace" | "project" | "own">>;
}

const DEFINITIONS: Readonly<Record<AuthorizationAction, ActionDefinition>> = {
  "inference.execute": {
    resourceType: "inference",
    inheritable: true,
    roles: { org_admin: "organization", workspace_admin: "workspace", member: "workspace" },
  },
  "execution.read_own": {
    resourceType: "execution",
    inheritable: true,
    roles: { org_admin: "own", workspace_admin: "own", member: "own" },
  },
  "usage.read_own": {
    resourceType: "usage",
    inheritable: true,
    roles: { org_admin: "own", workspace_admin: "own", member: "own" },
  },
  "usage.read_organization": {
    resourceType: "usage",
    inheritable: false,
    roles: { org_admin: "organization" },
  },
  "usage.read_workspace": {
    resourceType: "usage",
    inheritable: true,
    roles: { org_admin: "organization", workspace_admin: "workspace" },
  },
  "policy.manage_organization": {
    resourceType: "organization_policy",
    inheritable: false,
    roles: { org_admin: "organization" },
  },
  "policy.manage_workspace": {
    resourceType: "workspace_policy",
    inheritable: true,
    roles: { org_admin: "organization", workspace_admin: "workspace" },
  },
  "project.manage": {
    resourceType: "project",
    inheritable: true,
    roles: { org_admin: "organization", workspace_admin: "workspace" },
  },
  "gateway_key.manage_organization": {
    resourceType: "organization_gateway_key",
    inheritable: false,
    roles: { org_admin: "organization" },
  },
  "gateway_key.manage_workspace": {
    resourceType: "workspace_gateway_key",
    inheritable: true,
    roles: { org_admin: "organization", workspace_admin: "workspace" },
  },
  "credential.resolve": { resourceType: "credential", inheritable: true, roles: {} },
  "credential.manage_organization": {
    resourceType: "credential",
    inheritable: false,
    roles: { org_admin: "organization" },
  },
  "credential.manage_workspace": {
    resourceType: "credential",
    inheritable: true,
    roles: { org_admin: "organization", workspace_admin: "workspace" },
  },
  "credential.manage": { resourceType: "credential", inheritable: false, roles: {} },
  "audit.read_organization": {
    resourceType: "organization_audit",
    inheritable: false,
    roles: { org_admin: "organization" },
  },
  "audit.read_workspace": {
    resourceType: "workspace_audit",
    inheritable: true,
    roles: { org_admin: "organization", workspace_admin: "workspace" },
  },
  "principal.manage": {
    resourceType: "principal",
    inheritable: false,
    roles: { org_admin: "organization" },
  },
};

const ACTION_SET = new Set<string>(AUTHORIZATION_ACTIONS);

/** Central default-deny evaluator for the ADR-0030/0036 action-resource matrix. */
export class AuthorizationService {
  authorize(context: AuthContext, request: AuthorizationRequest): void {
    const { action, resourceType, tenant } = request;
    if (!ACTION_SET.has(action) || !tenant?.organizationId) this.deny("unknown_action_or_scope");
    const definition = DEFINITIONS[action as AuthorizationAction];
    if (!definition || definition.resourceType !== resourceType)
      this.deny("resource_type_mismatch");
    if (!validTenantHierarchy(context.tenant) || !validTenantHierarchy(tenant))
      this.deny("invalid_tenant_hierarchy");
    if (!validResourceScope(resourceType, tenant)) this.deny("invalid_resource_scope");
    if (!validActionScope(action, tenant)) this.deny("invalid_action_scope");
    if (!scopeContains(context.tenant, tenant, definition.inheritable))
      this.deny("scope_not_granted");

    if (action.endsWith("_own")) {
      if (
        !context.principalId ||
        !context.principalType ||
        request.ownerPrincipalId !== context.principalId
      )
        this.deny("owner_principal_mismatch");
    }

    if (context.principalType === "application") {
      // Applications never inherit human roles. Explicit grants are exact action
      // strings, and their authenticated scope is the maximum scope boundary.
      if (!context.permissions?.includes(action)) this.deny("principal_permission_missing");
      if (!sameScope(context.tenant, tenant)) this.deny("principal_scope_mismatch");
      return;
    }

    if (context.permissions?.includes(action)) return;
    if (!context.role) this.deny("principal_role_missing");
    const requiredScope = definition.roles[context.role];
    if (!requiredScope) this.deny("role_not_permitted");
    if (!roleScopeAllows(requiredScope, context, tenant, request.ownerPrincipalId)) {
      this.deny("role_scope_mismatch");
    }
  }

  private deny(reason: string): never {
    // The response remains non-enumerating; a stable, non-sensitive reason
    // code is included for security audit telemetry and policy diagnostics.
    throw new GatewayError("FORBIDDEN", "The requested action is not authorized.", false, {
      reason,
    });
  }
}

function validTenantHierarchy(tenant: TenantContext): boolean {
  return (
    Boolean(tenant.organizationId?.trim()) &&
    (tenant.workspaceId === undefined || Boolean(tenant.workspaceId.trim())) &&
    (tenant.projectId === undefined ||
      Boolean(tenant.projectId.trim() && tenant.workspaceId?.trim())) &&
    (tenant.userId === undefined || Boolean(tenant.userId.trim()))
  );
}

function validResourceScope(type: ResourceType, tenant: TenantContext): boolean {
  if (
    type === "organization_policy" ||
    type === "organization_gateway_key" ||
    type === "organization_audit" ||
    type === "principal"
  ) {
    return !tenant.workspaceId && !tenant.projectId && !tenant.userId;
  }
  if (
    type === "workspace_policy" ||
    type === "workspace_gateway_key" ||
    type === "workspace_audit"
  ) {
    return Boolean(tenant.workspaceId) && !tenant.projectId && !tenant.userId;
  }
  if (type === "project") return Boolean(tenant.workspaceId && tenant.projectId && !tenant.userId);
  if (type === "inference" || type === "execution" || type === "usage" || type === "credential") {
    return !tenant.projectId || Boolean(tenant.workspaceId);
  }
  return false;
}

function validActionScope(action: string, tenant: TenantContext): boolean {
  switch (action) {
    case "usage.read_organization":
    case "policy.manage_organization":
    case "gateway_key.manage_organization":
    case "credential.manage_organization":
    case "audit.read_organization":
    case "principal.manage":
      return !tenant.workspaceId && !tenant.projectId && !tenant.userId;
    case "usage.read_workspace":
    case "policy.manage_workspace":
    case "gateway_key.manage_workspace":
    case "credential.manage_workspace":
    case "audit.read_workspace":
      return Boolean(tenant.workspaceId) && !tenant.projectId && !tenant.userId;
    case "project.manage":
      return Boolean(tenant.workspaceId && tenant.projectId && !tenant.userId);
    default:
      return true;
  }
}

function sameScope(left: TenantContext, right: TenantContext): boolean {
  return (
    left.organizationId === right.organizationId &&
    left.workspaceId === right.workspaceId &&
    left.projectId === right.projectId &&
    left.userId === right.userId
  );
}

function scopeContains(
  grant: TenantContext,
  resource: TenantContext,
  inheritable: boolean,
): boolean {
  if (!grant.organizationId || grant.organizationId !== resource.organizationId) return false;
  // userId is identity attribution, never a caller-controlled scope selector.
  if (resource.userId !== undefined && resource.userId !== grant.userId) return false;
  if (grant.projectId)
    return resource.workspaceId === grant.workspaceId && resource.projectId === grant.projectId;
  if (grant.workspaceId) {
    if (resource.workspaceId !== grant.workspaceId) return false;
    if (resource.projectId && !inheritable) return false;
    return true;
  }
  if ((resource.workspaceId || resource.projectId) && !inheritable) return false;
  return true;
}

function roleScopeAllows(
  scope: "organization" | "workspace" | "project" | "own",
  context: AuthContext,
  resource: TenantContext,
  ownerPrincipalId?: string,
): boolean {
  if (scope === "own")
    return Boolean(
      context.principalId && ownerPrincipalId === context.principalId && context.principalType,
    );
  if (scope === "organization") return true;
  if (!context.tenant.workspaceId || resource.workspaceId !== context.tenant.workspaceId)
    return false;
  if (scope === "workspace") return true;
  return Boolean(context.tenant.projectId && resource.projectId === context.tenant.projectId);
}
