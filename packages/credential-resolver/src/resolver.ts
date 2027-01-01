import { GatewayError, isGatewayError } from "@ai-gateway/core-contracts";
import type { CredentialScope } from "@ai-gateway/config";
import type {
  CredentialResolver,
  ResolutionChain,
  ScopedCredential,
  TenantContext,
} from "./types.js";
import type { AuditLogger } from "./audit.js";
import type { CredentialStore } from "./store/credential-store.js";
import type { CredentialEncryptor } from "./encryption.js";

export interface DefaultCredentialResolverOptions {
  chain: ResolutionChain;
  auditLogger: AuditLogger;
  /** Who to attribute audit events to when the caller doesn't supply one. */
  defaultActor?: string;
}

/**
 * architecture Â§11, verbatim signature. Wraps a `ResolutionChain` with the
 * two things architecture places at this layer rather than the chain's:
 * audit logging (architecture Â§15.4/Â§20.3 â€” "at scope-decision granularity")
 * and turning a chain miss into a thrown `GatewayError("CREDENTIAL_NOT_FOUND")`
 * (the chain itself returns `null` per architecture Â§15.2's own signature;
 * `CredentialResolver.resolve` does not return `null`, per architecture
 * Â§11 â€” someone has to bridge the two, and that someone is this class).
 */
export class DefaultCredentialResolver implements CredentialResolver {
  private readonly chain: ResolutionChain;
  private readonly auditLogger: AuditLogger;
  private readonly defaultActor: string;

  constructor(options: DefaultCredentialResolverOptions) {
    this.chain = options.chain;
    this.auditLogger = opt¶»§q«^