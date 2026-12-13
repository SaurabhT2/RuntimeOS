import { GatewayError } from "@ai-gateway/core-contracts";
import type { TenantContext } from "./types.js";

/**
 * Resolves the execution tenant from trusted authentication context.
 * The v1 body tenant remains for compatibility but is only an assertion.
 * Omitted fields are inherited from authentication; supplied fields must
 * match the authenticated scope exactly.
 */
export function resolveAuthenticatedTenant(
  requested: TenantContext,
  authenticated: TenantContext,
): TenantContext {
  const fields: (keyof TenantContext)[] = [
    "organizationId",
    "workspaceId",
    "projectId",
    "userId",
  ];

  for (const field of fields) {
    const supplied = requested[field];
    if (supplied !== undefined && supplied !== authenticated[field]) {
      throw new GatewayError(
        "FORBIDDEN",
        "The requested tenant scope is not authorized for this API key.",
        false,
      );
    }
  }

  return { ...authenticated };
}
