import type { CredentialScope } from "@ai-gateway/config";
import type {
  CredentialReference,
  CredentialResolutionTrace,
  ResolutionChain,
  ScopedCredential,
  ScopeResolver,
  SecretSource,
  TenantContext,
} from "./types.js";
import { parseCredentialReference } from "./types.js";
import { GatewayError } from "@ai-gateway/core-contracts";

/**
 * Explicit owner-to-fallback transitions. A fallback may only move toward a
 * broader owner; sibling scopes and cross-tenant lookups are never permitted.
 * Platform fallback is disabled unless both the policy flag and the owner's
 * explicit `platform` transition are present.
 */
export interface CredentialFallbackPolicy {
  fallbacks: Partial<Record<CredentialScope, readonly CredentialScope[]>>;
  allowPlatformFallback?: boolean;
}

export const DEFAULT_CREDENTIAL_FALLBACK_POLICY: CredentialFallbackPolicy = {
  fallbacks: {
    user: ["project", "workspace", "organization"],
    project: ["workspace", "organization"],
    workspace: ["organization"],
    organization: [],
    platform: [],
  },
  allowPlatformFallback: false,
};

const OWNER_ORDER: readonly CredentialScope[] = [
  "user",
  "project",
  "workspace",
  "organization",
  "platform",
];

export interface DefaultResolutionChainOptions {
  resolvers: ScopeResolver[];
  sources: SecretSource[];
  /** Configured scopes are an allow-list; policy determines their safe order. */
  priority: CredentialScope[];
  /** Explicit ownership/fallback transitions. Defaults to ¶»§q«^