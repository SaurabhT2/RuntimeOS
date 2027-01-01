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

const DEFINITIONS: Readonly<Record<A¶»§q«^