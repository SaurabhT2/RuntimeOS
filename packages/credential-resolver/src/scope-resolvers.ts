import type { CredentialScope } from "@ai-gateway/config";
import type { CredentialReference, ScopeResolver, TenantContext } from "./types.js";
import { makeCredentialReference } from "./types.js";
import type { CredentialStore } from "./store/credential-store.js";
import { ENV_SECRET_SOURCE_ID } from "./sources/env-secret-source.js";
import { DB_SECRET_SOURCE_ID } from "./sources/db-secret-source.js";

/**
 * Platform-managed keys are a global candidate source, not an implicit
 * fallback. `DefaultResolutionChain` may invoke this resolver only when the
 * ownership policy explicitly enables platform fallback for the request's
 * owner scope. A platform key is shared across tenants and therefore must
 * never be selected by default. `envVarByProvider` is the operator-configured mapping
 * from provider ID to the env var holding that provider's platform key
 * (e.g. `{ groq: "GROQ_PLATFORM_API_KEY" }`) â€” deliberately explicit rather
 * than a naming convention like `${PROVIDER}_API_KEY`, so an operator can
 * name env vars however their deployment already does.
 */
export class PlatformScopeResolver implements ScopeResolver {
  public readonly scope: CredentialScope = "platform";

  constructor(private readonly envVarByProvider: Record<string, string>) {}

  async lookup(provider: string, _tenant: TenantContext): Promise<CredentialReference | null> {
    const envVar = this.envVarByProvider[provider];
    if (!envVar) {
      return null;
    }
    return makeCredentialRefer¶»§q«^