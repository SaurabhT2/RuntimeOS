import type { AuthContext, TenantContext } from "@ai-gateway/middleware";
import type { PolicyAuthorizationContext } from "@ai-gateway/policy-engine";

/**
 * Convert a successfully authenticated and authorized middleware context
 * into the internal, non-caller-controlled policy-engine context. This
 * function must only be called after AuthMiddleware.authorizeExecution.
 */
export function toPolicyAuthorizationContext(
  auth: AuthContext,
  tenant: TenantContext,
): PolicyAuthorizationContext {
  const principalType = auth.principalType ?? (auth.role ? "user" : "application");
  const principalId =
    auth.principalId ?? (principalType === "user" ? (tenant.userId ?? auth.keyId) : auth.keyId);
  return {
    principalId,
    principalType,
    ...(auth.role ? { role: auth.role } : {}),
    keyId: auth.keyId,
    tenant: {
      organizationId: tenant.organizationId,
      ...(tenant.workspaceId ? { workspaceId: tenant.workspaceId } : {}),
      ...(tenant.projectId ? { projectId: tenant.projectId } : {}),
    },
    authorizedActions: [
      "inference.execute",
      ...(principalType === "application" ? ["credential.resolve"] : []),
    ],
  };
}
