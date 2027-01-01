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
        "Durable id¶»§q«^