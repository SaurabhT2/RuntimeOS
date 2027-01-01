# @ai-gateway/credential-resolver

**Status:** implemented (EM-2). Env-var and DB-backed credential resolution
with audit logging (architecture §15, §16, §20.3, §20.4; Blueprint §8.4).
Vault/cloud secret managers (AWS Secrets Manager, Azure Key Vault, GCP
Secret Manager) are explicitly **out of scope for EM-2** (Blueprint §7) —
see Deferred Work below.

## Public API

- `CredentialResolver.resolve(provider, tenant)` (architecture §11,
  verbatim) — `DefaultCredentialResolver` is the shipped implementation:
  resolves via a `ResolutionChain`, audit-logs the outcome (full detail,
  including any underlying error's message), and throws a redacted,
  generic error on any failure — `GatewayError("CREDENTIAL_NOT_FOUND", ...)`
  whether the chain found nothing or a layer beneath it raised a
  credential-specific error, or `GatewayError("INTERNAL_ERROR", ...)` for
  anything else — never revealing which scope(s) were tried or any
  operational detail (row IDs, env var names) to the caller (architecture
  §19.1).
- `ResolutionChain.resolve(provider, tenant)` (architecture §15.2,
  verbatim) — `DefaultResolutionChain` tries each configured `ScopeResolver`
  in `GatewayConfig.credentialPriority` order, most-specific first, and
  short-circuits on the first hit.
- `ScopeResolver` (architecture §15.2, verbatim) — `PlatformScopeResolver`
  (env-backed, one key per provider, no tenant scoping) and
  `DbScopeResolver` (one instance per `user`/`project`/`workspace`/
  `o���q�^