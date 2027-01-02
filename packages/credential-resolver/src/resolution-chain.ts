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
  /** Explicit ownership/fallback transitions. Defaults to safe tenant-local fallback only. */
  fallbackPolicy?: CredentialFallbackPolicy;
  /** Optional per-credential TTL (seconds) attached to every resolved `ScopedCredential`. */
  ttlSeconds?: number;
}

/** Resolves only within the caller's owner hierarchy and records the scopes tried. */
export class DefaultResolutionChain implements ResolutionChain {
  private readonly resolversByScope: Map<CredentialScope, ScopeResolver>;
  private readonly sourcesById: Map<string, SecretSource>;
  private readonly priority: Set<CredentialScope>;
  private readonly fallbackPolicy: CredentialFallbackPolicy;
  private readonly ttlSeconds: number | undefined;

  constructor(options: DefaultResolutionChainOptions) {
    this.resolversByScope = new Map(
      options.resolvers.map((resolver) => [resolver.scope, resolver] as const),
    );
    this.sourcesById = new Map(options.sources.map((source) => [source.id, source] as const));
    this.priority = new Set(options.priority);
    const suppliedPolicy = options.fallbackPolicy ?? DEFAULT_CREDENTIAL_FALLBACK_POLICY;
    this.fallbackPolicy = {
      fallbacks: Object.fromEntries(
        Object.entries(suppliedPolicy.fallbacks).map(([scope, fallbacks]) => [
          scope,
          [...fallbacks],
        ]),
      ) as Partial<Record<CredentialScope, readonly CredentialScope[]>>,
      allowPlatformFallback: suppliedPolicy.allowPlatformFallback === true,
    };
    this.ttlSeconds = options.ttlSeconds;
    this.validateFallbackPolicy(this.fallbackPolicy);
  }

  async resolve(provider: string, tenant: TenantContext): Promise<ScopedCredential | null> {
    return (await this.resolveWithTrace(provider, tenant)).credential;
  }

  async resolveWithTrace(
    provider: string,
    tenant: TenantContext,
  ): Promise<CredentialResolutionTrace> {
    const ownerScope = this.getOwnerScope(tenant);
    const configuredFallbacks = this.fallbackPolicy.fallbacks[ownerScope] ?? [];
    const allowedScopes = [ownerScope, ...configuredFallbacks].filter(
      (scope) => scope !== "platform" || this.fallbackPolicy.allowPlatformFallback === true,
    );
    const orderedScopes = allowedScopes.filter((scope) => this.priority.has(scope));
    const policyBlockedScopes = OWNER_ORDER.filter(
      (scope) => this.priority.has(scope) && !allowedScopes.includes(scope),
    );
    const attemptedScopes: CredentialScope[] = [];

    for (const scope of orderedScopes) {
      // A tenant-scoped resolver is never invoked without its exact owner ID.
      if (!this.hasOwnerForScope(scope, tenant)) continue;
      const resolver = this.resolversByScope.get(scope);
      if (!resolver) continue;
      attemptedScopes.push(scope);
      const reference: CredentialReference | null = await resolver.lookup(provider, tenant);
      if (reference === null) continue;
      const key = await this.dereference(reference);
      return {
        credential: { key, scope, credentialReference: reference, ttl: this.ttlSeconds },
        ownerScope,
        attemptedScopes,
        policyBlockedScopes,
      };
    }
    return { credential: null, ownerScope, attemptedScopes, policyBlockedScopes };
  }

  private getOwnerScope(tenant: TenantContext): CredentialScope {
    if (typeof tenant.organizationId !== "string" || tenant.organizationId.trim().length === 0) {
      throw new GatewayError(
        "CREDENTIAL_INVALID",
        "Credential resolution requires a valid organization owner",
        false,
      );
    }
    for (const scope of OWNER_ORDER) {
      if (scope === "platform") continue;
      const field = this.ownerField(scope);
      if (
        field &&
        tenant[field] !== undefined &&
        (typeof tenant[field] !== "string" || tenant[field]!.trim().length === 0)
      ) {
        throw new GatewayError("CREDENTIAL_INVALID", `Credential ${scope} owner is invalid`, false);
      }
    }
    for (const scope of OWNER_ORDER) {
      if (scope === "platform") continue;
      const field = this.ownerField(scope);
      if (field && tenant[field] !== undefined) return scope;
    }
    return "organization";
  }

  private hasOwnerForScope(scope: CredentialScope, tenant: TenantContext): boolean {
    if (scope === "platform") return this.fallbackPolicy.allowPlatformFallback === true;
    const field = this.ownerField(scope);
    return field !== null && typeof tenant[field] === "string" && tenant[field]!.trim().length > 0;
  }

  private ownerField(scope: CredentialScope): keyof TenantContext | null {
    switch (scope) {
      case "user":
        return "userId";
      case "project":
        return "projectId";
      case "workspace":
        return "workspaceId";
      case "organization":
        return "organizationId";
      case "platform":
        return null;
    }
  }

  private validateFallbackPolicy(policy: CredentialFallbackPolicy): void {
    for (const [owner, fallbacks] of Object.entries(policy.fallbacks) as [
      CredentialScope,
      readonly CredentialScope[],
    ][]) {
      if (!OWNER_ORDER.includes(owner) || !Array.isArray(fallbacks)) {
        throw new GatewayError(
          "CREDENTIAL_INVALID",
          `Invalid credential fallback owner: ${String(owner)}`,
          false,
        );
      }
      const ownerIndex = OWNER_ORDER.indexOf(owner);
      const seen = new Set<CredentialScope>();
      let previousIndex = ownerIndex;
      for (const fallback of fallbacks) {
        const fallbackIndex = OWNER_ORDER.indexOf(fallback);
        if (
          !OWNER_ORDER.includes(fallback) ||
          seen.has(fallback) ||
          fallbackIndex <= previousIndex
        ) {
          throw new GatewayError(
            "CREDENTIAL_INVALID",
            `Invalid credential fallback transition from ${owner} to ${fallback}`,
            false,
          );
        }
        previousIndex = fallbackIndex;
        if (fallback === "platform" && policy.allowPlatformFallback !== true) {
          throw new GatewayError(
            "CREDENTIAL_INVALID",
            "Platform credential fallback requires explicit enablement",
            false,
          );
        }
        seen.add(fallback);
      }
    }
  }

  private async dereference(reference: CredentialReference): Promise<string> {
    const parsed = parseCredentialReference(reference);
    if (!parsed) {
      throw new GatewayError(
        "CREDENTIAL_INVALID",
        `Malformed credential reference: "${reference}"`,
        false,
      );
    }
    const source = this.sourcesById.get(parsed.sourceId);
    if (!source) {
      throw new GatewayError(
        "CREDENTIAL_INVALID",
        `No SecretSource registered for id "${parsed.sourceId}" (reference: "${reference}")`,
        false,
      );
    }
    return source.fetch(reference);
  }
}
