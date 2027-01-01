import { GatewayError } from "@ai-gateway/core-contracts";
import type { Telemetry } from "@ai-gateway/telemetry";
import type { AuthenticatedPrincipalRecord, PostgresIdentityStore } from "./identity-store.js";
import type { ApiKeyRecord, AuthContext, TenantContext } from "./types.js";
import {
  AuthorizationService,
  type AuthorizationRequest,
  type ResourceType,
} from "./authorization.js";

export interface AuthMiddlewareOptions {
  /** Bootstrap/test-only key mappings. Production uses the durable identity store. */
  keys: ApiKeyRecord[];
  telemetry: Telemetry;
  identityStore?: Pick<PostgresIdentityStore, "authenticate">;
  audience?: string;
}

export class AuthMiddleware {
  private readonly byKey: Map<string, ApiKeyRecord>;
  private readonly telemetry: Telemetry;
  private readonly identityStore?: Pick<PostgresIdentityStore, "authenticate">;
  private readonly audience: string;
  private readonly authorization = new AuthorizationService();

  constructor(options: AuthMiddlewareOptions) {
    this.byKey = new Map(options.keys.map((record) => [record.apiKey, record]));
    this.telemetry = options.telemetry;
    this.identityStore = options.identityStore;
    this.audience = options.audience ?? "runtimeos.gateway";
  }

  /** Legacy synchronous authentication for local/test bootstrap keys only. */
  authenticate(apiKey: string | undefined): AuthContext {
    if (this.identityStore) {
      this.invalidCredential(
        "durable_auth_required",
        "Durable identity is configured; asynchronous principal authentication is required.",
      );
    }
    if (!apiKey) this.invalidCredential("missing_key", "No API key was supplied.");
    const record = this.byKey.get(apiKey);
    if (!record) this.invalidCredential("unknown_key", "The supplied API key is not recognized.");
    this.telemetry.recordMetric("middleware.auth.success", 1, {
      organizationId: record.tenant.organizationId,
    });
    return { tenant: record.tenant, role: record.role, keyId: maskKey(apiKey) };
  }

  /**
   * Durable authentication is authoritative whenever an identity store is
   * configured. The request tenant is used only to select one unambiguous
   * principal grant; it never supplies or expands the resulting scope.
   */
  async authenticateAsync(
    apiKey: string | undefined,
    requestedTenant?: TenantContext,
  ): Promise<AuthContext> {
    if (!this.identityStore) return this.authenticate(apiKey);
    if (!apiKey) this.invalidCredential("missing_key", "No API key was supplied.");
    if (!requestedTenant?.organizationId) {
      this.invalidCredential("missing_tenant_assertion", "An organization scope is required.");
    }
    const principal = await this.identityStore.authenticate(apiKey, this.audience);
    if (!principal)
      this.invalidCredential("unknown_key", "The supplied API key is not recognized.");
    const matchingGrants = principal.grants.filter((grant) =>
      grantMatchesAssertion(principal, grant, requestedTenant),
    );
    const scopes = new Map(
      matchingGrants.map((grant) => [
        `${grant.organizationId}\u0000${grant.workspaceId ?? ""}\u0000${grant.projectId ?? ""}`,
        grant,
      ]),
    );
    if (scopes.size !== 1) {
      this.telemetry.recordMetric("middleware.auth.failure", 1, {
        reason: scopes.size === 0 ? "no_matching_grant" : "ambiguous_grant",
      });
      throw new GatewayError(
        "CREDENTIAL_INVALID",
        "The credential has no unambiguous grant for the requested scope.",
        false,
      );
    }
    const selected = [...scopes.values()][0]!;
    const grantsAtScope = matchingGrants.filter(
      (grant) =>
        grant.organizationId === selected.organizationId &&
        grant.workspaceId === selected.workspaceId &&
        grant.projectId === selected.projectId,
    );
    const roles = [...new Set(grantsAtScope.flatMap((grant) => (grant.role ? [grant.role] : [])))];
    if (roles.length > 1) {
      this.telemetry.recordMetric("middleware.auth.failure", 1, { reason: "ambiguous_role" });
      throw new GatewayError(
        "CREDENTIAL_INVALID",
        "The principal has conflicting role grants for this scope.",
        false,
      );
    }
    const tenant: TenantContext = {
      organizationId: selected.organizationId,
      ...(selected.workspaceId ? { workspaceId: selected.workspaceId } : {}),
      ...(selected.projectId ? { projectId: selected.projectId } : {}),
      ...(principal.principalType === "user" ? { userId: principal.principalId } : {}),
    };
    const permissions = [
      ...new Set(grantsAtScope.flatMap((grant) => (grant.permission ? [grant.permission] : []))),
    ];
    this.telemetry.recordMetric("middleware.auth.success", 1, {
      organizationId: tenant.organizationId,
      principalType: principal.principalType,
    });
    return {
      tenant,
      role: roles[0],
      principalId: principal.principalId,
      principalType: principal.principalType,
      permissions,
      keyId: principal.keyId,
    };
  }

  /** Default-deny authorization. Existing callers may pass a tenant and optional resource type. */
  authorize(
    context: AuthContext,
    action: string,
    resourceTenant: TenantContext,
    resourceType: ResourceType = inferResourceType(action),
    ownerPrincipalId?: string,
  ): void {
    this.authorizeResource(context, {
      action,
      resourceType,
      tenant: resourceTenant,
      ownerPrincipalId,
    });
  }

  /** Authorizes the complete inference capability set before any provider credential lookup. */
  authorizeExecution(context: AuthContext, tenant: TenantContext): void {
    this.authorizeResource(context, {
      action: "inference.execute",
      resourceType: "inference",
      tenant,
    });
    if (context.principalType === "application") {
      this.authorizeResource(context, {
        action: "credential.resolve",
        resourceType: "credential",
        tenant,
      });
    }
  }

  authorizeResource(context: AuthContext, request: AuthorizationRequest): void {
    try {
      this.authorization.authorize(context, request);
    } catch (error) {
      // Redacted security audit signal: no resource IDs, user IDs, secrets or
      // caller-controlled tenant fields are written to telemetry.
      const reason =
        error instanceof GatewayError && typeof error.details?.reason === "string"
          ? error.details.reason
          : "policy_denied";
      this.telemetry.log("warn", "middleware.authorization.denied", {
        action: request.action,
        resourceType: request.resourceType,
        principalType: context.principalType ?? "legacy",
        keyId: context.keyId,
        reason,
      });
      this.telemetry.recordMetric("middleware.authorization.denied", 1, {
        action: request.action,
        resourceType: request.resourceType,
        reason,
      });
      throw error;
    }
  }

  private invalidCredential(reason: string, message: string): never {
    this.telemetry.recordMetric("middleware.auth.failure", 1, { reason });
    throw new GatewayError("CREDENTIAL_INVALID", message, false);
  }
}

function inferResourceType(action: string): ResourceType {
  switch (action) {
    case "inference.execute":
      return "inference";
    case "execution.read_own":
      return "execution";
    case "usage.read_own":
    case "usage.read_organization":
    case "usage.read_workspace":
      return "usage";
    case "policy.manage_organization":
      return "organization_policy";
    case "policy.manage_workspace":
      return "workspace_policy";
    case "project.manage":
      return "project";
    case "gateway_key.manage_organization":
      return "organization_gateway_key";
    case "gateway_key.manage_workspace":
      return "workspace_gateway_key";
    case "credential.resolve":
    case "credential.manage":
    case "credential.manage_organization":
    case "credential.manage_workspace":
      return "credential";
    case "audit.read_organization":
      return "organization_audit";
    case "audit.read_workspace":
      return "workspace_audit";
    case "principal.manage":
      return "principal";
    default:
      return "inference";
  }
}

function grantMatchesAssertion(
  principal: AuthenticatedPrincipalRecord,
  grant: AuthenticatedPrincipalRecord["grants"][number],
  requested: TenantContext,
): boolean {
  if (grant.organizationId !== requested.organizationId) return false;
  if (requested.workspaceId !== undefined && grant.workspaceId !== requested.workspaceId)
    return false;
  if (requested.projectId !== undefined && grant.projectId !== requested.projectId) return false;
  if (requested.userId !== undefined) {
    if (principal.principalType !== "user" || requested.userId !== principal.principalId)
      return false;
  }
  return true;
}

function maskKey(apiKey: string): string {
  return apiKey.length <= 8 ? "****" : `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}`;
}
