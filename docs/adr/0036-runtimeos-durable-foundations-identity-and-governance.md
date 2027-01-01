# ADR-0036: RuntimeOS Durable Foundations, Identity and Governance Decisions

**Status:** Accepted — normative decision for R-01 through R-08 and resolution of ADR-0029 through ADR-0032  
**Date:** 2026-12-30  
**Decision authority:** RuntimeOS programme owner  
**Scope:** Durable persistence, shared state, principal identity, authorization, credential ownership, provider/model selection, secret management and runtime configuration.

## Context

RuntimeOS must be an application-agnostic inference execution control plane. Its production security and consistency guarantees cannot depend on process-local stores, implicit platform spend, authentication-only authorization or request-body identity assertions. The previous ADRs described the gaps and candidate directions but left key choices unresolved.

This ADR selects concrete defaults and compatibility rules. It does not claim that the selected adapters have already been implemented or deployed. The implementation status remains tracked independently in the R-00–R-41 feature register.

## Decisions

### 1. Persistence and data ownership (R-01, R-02, R-04, R-08)

**PostgreSQL is the canonical durable system of record.** Use standard PostgreSQL with explicit SQL migrations and transaction semantics. Keep storage interfaces vendor-neutral and avoid Supabase-specific APIs in core packages. PostgreSQL is responsible for:

- provider/model registry records and immutable model revisions;
- principals, principal grants, gateway credential verifiers and lifecycle metadata;
- encrypted BYOK credential records and ownership provenance;
- versioned runtime configuration, audit events and durable operational records.

All durable stores must support tenant-scoped queries and database-enforced uniqueness/foreign-key constraints. Secrets are never stored in plaintext. Migrations are forward-only, versioned, repeatable in CI, and have a documented backup/restore and rollback procedure. Schema changes must be additive where possible.

The in-memory implementations remain valid for tests and explicitly local development only. A production profile must fail startup if any required durable adapter is absent. There is no silent fallback from a configured production store to memory.

### 2. Shared ephemeral/distributed state (R-03)

**Redis is the shared coordination backend** for rate-limit counters, response-cache entries, provider health, circuit-breaker state and other ephemeral cross-instance coordination. PostgreSQL remains the durable system of record; Redis is not the source of truth for principals, credentials, model registry or audit history.

Redis operations must use bounded TTLs and namespaced keys. Tenant identity is part of every tenant-scoped key. Loss of Redis must not silently disable security controls: rate limiting and circuit-breaker behavior must follow an explicit fail-closed or bounded degraded-mode policy per control. Cache loss may degrade to cache misses. Two-instance tests must prove shared rate-limit and breaker behavior.

### 3. Principal and gateway credential model (R-04)

Adopt the ADR-0029 model:

- Principal types are `user` and `application`; each has an opaque, immutable `principal_id`, enabled/disabled state and tenant-scoped grants.
- A gateway API key is a credential attached to exactly one principal; it is not the principal and does not carry independent tenant/role authority.
- Persist only a one-way keyed verifier (HMAC-SHA-256 with a separately managed pepper) and a non-secret key identifier/prefix. Never persist or log recoverable plaintext gateway keys.
- Support overlapping active keys during rotation, expiry, immediate revocation and last-used metadata. Revocation must invalidate authorization promptly across instances.
- Service principals have no implied human `userId`. Delegated human execution is **deferred** until a trusted issuer/audience/expiry/subject/tenant validation and token-exchange design is implemented. Request-body `userId` is never delegation evidence.
- Existing environment-configured API keys are a migration/bootstrap mechanism only. They may be used in local/test mode; production must load provisioned principal/key records from PostgreSQL.

### 4. Default-deny authorization model (R-05)

Adopt the ADR-0030 resource/action model. Every protected operation declares an action and resource type. Missing, unknown, expired, disabled or ambiguous grants deny. Tenant ancestry must be checked for every resource; resource IDs are selectors, not authority.

Human role baseline:

- `org_admin`: inference execution and organization-scoped usage, policy, credentials, keys, principals and audit administration; may inherit downward only for explicitly inheritable actions.
- `workspace_admin`: inference execution and workspace-scoped usage, policy, credentials and workspace gateway keys within assigned workspaces; no organization administration.
- `member`: inference execution only within assigned project/workspace scope; read own execution/usage only. Project configuration administration is denied unless separately granted.
- No tenant role is a platform-operator role. Platform operations are out of scope for tenant RBAC.

Application principals do not inherit human roles. They receive explicit workload permissions:

- `inference.execute` within the granted scope and task/provider/model policy;
- `execution.read_own` and `usage.read_own` only when explicitly granted;
- `credential.resolve` is an internal execution capability, not secret-read permission;
- credential/key/policy/principal management and audit access are denied unless separately granted.

The authorization decision is evaluated before provider credential resolution or provider invocation. Denials use a non-enumerating response and emit a redacted audit record. The first implementation covers every currently exposed protected route; new routes must declare an authorization action before registration.

### 5. Credential ownership and platform spend (R-02, R-07)

Adopt ADR-0031 with a stricter production default:

- Effective policy modes: `byok_required`, `platform_allowed`, `automatic`.
- **New production tenant default: `byok_required`.** Platform-managed provider credentials are not eligible unless an organization-level policy explicitly enables platform spend and an authorized organization administrator approves it.
- `automatic` is not permission to use platform spend; it follows the stored tenant/application policy. Missing policy resolves to `byok_required`.
- Scope precedence within eligible tenant-owned credentials remains user → project → workspace → organization. Platform credentials are a separate ownership class, never an implicit final fallback.
- An invalid, undecryptable or revoked credential fails closed. Do not fall through to a less-specific or platform credential on invalidity; fallback on absence is allowed only within the eligible ownership policy.
- Persist non-secret provenance: owner class, scope, provider, opaque credential reference, policy mode/version and decision. Never expose ciphertext, key material or internal source references to callers.

### 6. Provider/model selection (resolution of ADR-0032)

Task/capability-based automatic routing remains the default. Optional explicit hard constraints are accepted as an additive future contract:

- `providerId` may pin a provider; RuntimeOS can select among eligible models at that provider.
- `modelId` must be paired with `providerId` in the initial contract because model IDs are provider-scoped, not globally unique.
- A hard pin filters candidates before scoring and cannot be silently ignored.
- Provider pin fallback may only select another eligible model at the same provider. Provider+model pin may retry only that model; no cross-model/provider fallback.
- All pins remain subject to principal authorization, tenant allowlists, capabilities, health, residency, credential policy, rate and budget checks.
- Until the additive contract and implementation are shipped, v1 callers continue to use automatic routing; do not infer a pin from soft preferences.
- **R-13 contract clarification (2027-01-01):** a provider-scoped `modelAlias` is accepted as an alternative to `modelId`, never alongside it. Aliases are operator-registered on a `ModelDescriptor`, resolved only within the caller-pinned provider, and rejected if unknown or ambiguous. The policy engine resolves an alias to the canonical provider/model pair before capability filtering and plan assembly; the response records both the requested alias and selected canonical model ID. Alias resolution does not weaken any authorization, availability, capability, health, credential, rate or budget control.

### 7. Secret management and encryption (R-07)

**HashiCorp Vault Transit is the reference production key-management integration.** RuntimeOS stores ciphertext and key-version metadata in PostgreSQL; Vault Transit owns the encryption keys and performs envelope-encryption operations. Vault tokens are supplied through the deployment secret-injection mechanism, never committed or placed in application configuration files.

Keep a vendor-neutral KMS/secret-manager interface so AWS KMS, Azure Key Vault or GCP KMS can be added without changing credential domain contracts. The first production-supported adapter is Vault Transit. Startup in production must fail if Vault/KMS configuration is absent or the key is unreachable. Local AES-GCM with an ephemeral/generated key is permitted only in explicitly marked development/test profiles and must never be selected silently in production.

### 8. Runtime configuration control (R-08)

Runtime configuration is schema-validated, versioned and stored durably in PostgreSQL. Each accepted change records actor, timestamp, version, change summary and audit correlation. Rollout is staged: validate candidate → persist immutable version → activate version → observe health → retain previous version for rollback. Invalid configuration never replaces the last-known-good version.

Security-sensitive controls (authorization, credential ownership, secret backend, production storage requirements) cannot be hot-reloaded into a weaker state without an explicit authorized administrative action and audit. The production profile rejects development defaults, in-memory stores, ephemeral encryption keys and implicit platform-spend fallback.

## Migration and compatibility

- Preserve the frozen v1 execution request contract. Principal identity and authorization context are internal trusted context, not caller-supplied tenant assertions.
- Existing `GATEWAY_API_KEYS_JSON` entries are imported into principal/key records by an explicit migration/bootstrap tool; do not log raw keys. A cutover must verify the key mapping before disabling legacy environment authentication.
- Existing in-memory stores remain for tests and local development, not production.
- No production data migration or deployment is authorized by this ADR. Migration scripts must be reviewed and exercised against disposable databases before use against a real environment.

## Acceptance implications

This ADR resolves the architecture choices but does **not** close R-01–R-08. Closure requires concrete PostgreSQL, Redis and Vault adapters, migrations, production composition-root wiring, default-deny authorization on all exposed routes, restart and multi-instance tests, secret redaction, and successful CI/runtime evidence.

## Supersession

This decision resolves and supersedes the open questions in ADR-0029, ADR-0030, ADR-0031 and ADR-0032. Those records remain as rationale/history and point here for the binding decision.
