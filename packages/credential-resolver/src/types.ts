import type { CredentialScope } from "@ai-gateway/config";

/**
 * architecture Â§10.3's `ExecuteRequest.tenant` shape, structurally
 * duplicated here as its own named type. architecture Â§15.2 references
 * `TenantContext` in `ResolutionChain.resolve`/`ScopeResolver.lookup`
 * without defining it in `core-contracts` (where `ExecuteRequest` itself
 * lives) â€” designed, not specified, matching this codebase's established
 * precedent for interface details architecture references but doesn't
 * spell out in the same section (e.g. EM-1's `ScopedCredential`,
 * `NormalizedChunk`).
 *
 * Deliberately structurally identical to `ExecuteRequest["tenant"]` (same
 * field names, same optionality) so that `orchestrator` (EM-4) can pass
 * `req.tenant` directly to `CredentialResolver.resolve()` with no mapping
 * step required â€” TypeScript's structural typing makes this work without
 * `credential-resolver` needing a dependency edge on `core-contracts` for
 * this type specifically (it already depends on `core-contracts` for other
 * reasons, but this type doesn't need to be re-exported from there).
 */
export interface TenantContext {
  organizationId: string;
  workspaceId?: string;
  projectId?: string;
  userId?: string;
}

/**
 * architecture Â§11 (`ProviderAdapter.invoke()`/`invokeStream()`/
 * `healthCheck()` and `CredentialResolver.resolve()` â€” shape not spelled
 * out there beyond the type name). Field-for-field identical to
 * `@ai-gateway/provider-sdk`'s `ScopedCredenti¶»§q«^