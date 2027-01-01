import { z } from "zod";
import type { TaskType } from "@ai-gateway/core-contracts";

/**
 * The five credential scopes, most-specific first (architecture Â§15.1).
 * `GatewayConfig.credentialPriority` orders these for the Credential
 * Resolver's resolution chain (architecture Â§15.2) â€” `config` only carries
 * the ordering; `credential-resolver` (Wave 2) is the package that acts on
 * it.
 */
export const CREDENTIAL_SCOPES = [
  "user",
  "project",
  "workspace",
  "organization",
  "platform",
] as const;

export type CredentialScope = (typeof CREDENTIAL_SCOPES)[number];

/** Explicit credential owner-to-fallback policy. Platform fallback is opt-in. */
export interface CredentialFallbackPolicyConfig {
  fallbacks: Partial<Record<CredentialScope, CredentialScope[]>>;
  allowPlatformFallback: boolean;
}

export const DEFAULT_CREDENTIAL_FALLBACK_POLICY_CONFIG: CredentialFallbackPolicyConfig = {
  fallbacks: {
    user: ["project", "workspace", "organization"],
    project: ["workspace", "organization"],
    workspace: ["organization"],
    organization: [],
    platform: [],
  },
  allowPlatformFallback: false,
};

export const credentialFallbackPolicySchema = z.object({
  fallbacks: z.record(z.enum(CREDENTIAL_SCOPES), z.array(z.enum(CREDENTIAL_SCOPES))),
  allowPlatformFallback: z.boolean().default(false),
});

export const ROUTING_STRATEGIES = [
  "cost_optimized",
  "latency_optimized",
  "quality_optimized",
] as const;

export type RoutingStrategy = (typeof ROUTING_ST¶»§q«^