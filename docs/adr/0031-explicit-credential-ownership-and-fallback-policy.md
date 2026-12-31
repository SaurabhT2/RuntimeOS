# ADR-0031: Explicit Credential Ownership and Provider-Spend Fallback Policy

**Status:** Accepted — resolved by [ADR-0036](0036-runtimeos-durable-foundations-identity-and-governance.md)
**Date:** 2026-12-14  
**Scope:** Credential resolution policy for tenant-owned BYOK credentials and platform-managed provider credentials.

## Context

RuntimeOS currently resolves credentials through a configured scope chain. The default ordering is most-specific first: user, project, workspace, organization, then platform. `DefaultResolutionChain` returns the first matching credential and short-circuits. `PlatformScopeResolver` supplies an environment-backed platform credential as the final fallback.

This is useful for a hosted gateway, but it does not express the caller's or tenant's intended spend ownership. A request that has no tenant-owned provider key can transparently use platform spend. There is no request/policy distinction between BYOK-required execution and execution where platform credentials are permitted. The resolver also returns the selected credential scope, but the public execution lifecycle does not yet persist a complete credential-owner attribution record.

The current `ExecuteRequest` contract is frozen and has no credential-ownership field. Credential resolution is an internal service seam, and a consumer-supplied request body must not be trusted to grant permission to spend platform funds.

## Proposed decision

### 1. Make credential ownership an explicit policy decision

Define an internal, typed effective credential policy with three modes:

- **`byok_required`:** only eligible tenant-owned credentials may be resolved. Search the authorized user/project/workspace/organization scope chain. If no eligible, valid credential exists, fail closed with a typed credential error. Platform credentials are never considered.
- **`platform_allowed`:** tenant-owned credentials retain precedence; a platform-managed credential may be used only if the tenant's effective policy explicitly permits platform spend. Platform fallback is not implied by API-key authentication.
- **`automatic`:** use the tenant's effective policy and deployment configuration to determine eligible ownership classes and scope priority. Preserve most-specific-first resolution within the eligible scope chain. Platform fallback is eligible only when explicitly enabled by policy.

The effective policy is resolved from trusted tenant/application configuration, not from an untrusted body field. A caller may request a stricter mode such as `byok_required` only if the API contract later exposes that option; a caller must never be able to loosen tenant policy or enable platform spend by setting a request field.

### 2. Preserve scope precedence inside the eligible ownership class

Within tenant-owned credentials, retain the current order:

1. user
2. project
3. workspace
4. organization

Platform is a distinct ownership class, not simply another tenant scope. It is considered only after policy has established that platform spend is eligible.

A more-specific credential that exists but is invalid must not silently cause a less-specific or platform credential to be used. Resolution failure and absence are distinct operational events; fail closed on invalid/undecryptable credentials unless a separately approved recovery policy defines otherwise.

### 3. Record ownership provenance without exposing secrets

Every execution should carry an internal credential provenance record containing:

- ownership class: `tenant_byok` or `platform_managed`;
- resolved scope: user/project/workspace/organization/platform;
- provider ID;
- opaque credential reference suitable for audit correlation, never the secret;
- effective credential-policy mode;
- policy decision/version identifier where available.

Use provenance for usage attribution, budget accounting, audit and support diagnostics. Never return provider secrets, encryption material, plaintext credentials, or internal secret-source references to callers.

### 4. Keep registration, validation and resolution separate

Credential registration must continue to encrypt before persistence and audit lifecycle events. Live provider validation remains a higher-level workflow that can call both the credential resolver and provider adapter. A credential must not be marked usable merely because encryption/storage succeeded.

Rotation should permit controlled overlap, explicit activation and revocation, and audit of the actor and outcome. RuntimeOS gateway API keys and provider BYOK credentials remain separate credential classes.

### 5. Compatibility and migration

- Do not change the frozen v1 `ExecuteRequest` until an additive contract ADR is accepted.
- Existing deployments can initially map their current behavior to `automatic` with platform fallback explicitly enabled in deployment policy.
- New production tenants should receive an explicit ownership policy; absence of policy must not silently mean permission to spend platform funds.
- Expose the effective mode and owner only as normalized, policy-safe metadata. Never expose a credential row ID or secret-source pointer as a public selector.

## Consequences

- Tenant spend ownership becomes predictable and auditable.
- BYOK-required tenants fail closed instead of consuming platform credentials unexpectedly.
- Hosted deployments can still offer platform-funded inference, but it becomes an explicit commercial/security policy.
- The credential resolver needs a policy-aware resolution input or a policy-filtered resolver chain; the existing first-hit chain alone cannot implement these semantics safely.
- Usage and budget records need credential-owner provenance to distinguish tenant-funded and platform-funded execution.
- Production defaults, tenant onboarding and any request-level override require an explicit decision before implementation.

## Alternatives considered

1. **Keep platform as an unconditional final fallback.** Rejected as the long-term default: it makes platform spend an implicit consequence of missing BYOK configuration.
2. **Always require BYOK.** Rejected as a universal rule: some hosted RuntimeOS offerings intentionally fund inference for tenants.
3. **Let the request body choose any ownership mode.** Rejected: an untrusted caller could enable platform spend or bypass tenant policy.
4. **Use one global precedence list without ownership policy.** Rejected: ordering alone cannot express whether a credential class is eligible.

## Follow-on decisions required

1. Confirm whether new tenants default to `byok_required` or whether a tenant onboarding policy must explicitly select a mode.
2. Decide whether a caller may request stricter BYOK-only execution per request, and how that option is authorized.
3. Define invalid-credential behavior: fail the request or permit a policy-approved fallback to another eligible tenant-owned credential.
4. Define credential provenance fields and the usage/budget ledger schema.
5. Define the administrative authority and approval process for enabling platform spend.

## Relationship to other decisions

- ADR-0028: authenticated tenant context is authoritative.
- ADR-0029: separates caller principal credentials from provider credentials.
- ADR-0030: management and execution permissions are default-deny and resource-scoped.
- ADR-0022: budget ledger durability and enforcement precedence.
- Phase 0 baseline: `docs/phase0/PHASE-0-CONTRACT-SECURITY-BASELINE.md`.

## Resolution

The open follow-on questions in this proposal are resolved by accepted [ADR-0036](0036-runtimeos-durable-foundations-identity-and-governance.md). ADR-0036 is the binding implementation decision and supersedes any conflicting provisional option in this historical proposal. This ADR is retained for context and rationale; implementation status is tracked separately in the RuntimeOS R-00–R-41 feature register.

## Implementation note — 2026-12-31

R-04 applies the same fail-closed principle to gateway caller identity: production defaults to PostgreSQL-backed principals and gateway credentials, requires `DATABASE_URL` plus `GATEWAY_IDENTITY_PEPPER`, and rejects `GATEWAY_API_KEYS_JSON`. Environment-configured API-key maps remain a local/test bootstrap mechanism only. The HMAC pepper is long-lived credential-verification material; rotate it only through a coordinated re-issuance plan because changing it invalidates existing gateway keys. See `docs/engineering/R-04-implementation-process.md`.
