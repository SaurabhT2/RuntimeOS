# ADR-0029: First-Class Application and Service Principals

**Status:** Accepted — resolved by [ADR-0036](0036-runtimeos-durable-foundations-identity-and-governance.md)
**Date:** 2026-12-14  
**Scope:** Gateway authentication identity, tenant attribution and delegated execution identity.

## Context

RuntimeOS is intended to be an independently consumable inference gateway. Its callers will include backend services and applications, not only individual human users. Meeting Intelligence is one example of a consuming application, but the identity model must remain application-neutral.

The current middleware resolves an API key directly to `{ tenant, role, keyId }`. The configured `ApiKeyRecord` stores the raw API key, tenant and role. There is no stable principal identifier or principal type. The v1 `ExecuteRequest.tenant` contains `organizationId`, optional `workspaceId`, `projectId` and `userId`, but no application/service identity.

This conflates three different concepts:

1. **Principal:** the human or non-human identity that is authorized to call RuntimeOS.
2. **Credential:** the API key or other authentication material proving possession of that identity.
3. **Tenant scope:** the organization/workspace/project boundary within which the principal is allowed to act.

A backend application cannot safely be represented as a human `userId`. Conversely, a service principal must not be allowed to assert an arbitrary human user in the request body and thereby obtain that user's permissions or attribution.

ADR-0028 establishes that the authenticated identity is authoritative and request-body tenant fields are assertions only. This ADR proposes the principal model that should supply that authenticated identity.

## Proposed decision

### 1. Make principal identity first-class

Define a stable principal record independent of its authentication credentials.

Minimum principal kinds:

- `user`: a human identity authenticated directly or through a trusted identity provider.
- `application`: a non-human application/service identity representing a backend product or workload.

A principal has a stable opaque `principalId`, a `principalType`, an enabled/disabled lifecycle state, and an explicitly granted tenant scope. Display names and application labels are metadata, never authorization identifiers.

Do not use API key IDs, API key prefixes, application names, or caller-supplied `userId` values as principal IDs.

### 2. Treat gateway keys as credentials attached to principals

A gateway API key authenticates one principal. It is not itself the principal and must not own an independent tenant or role definition.

The key record should reference:

- stable key ID;
- principal ID;
- secret verifier/hash (not recoverable plaintext);
- creation, expiry and revocation metadata;
- permitted authentication audience/environment;
- optional last-used metadata.

The principal owns the tenant grants and authorization assignments. Rotating a key must not change the principal's identity or tenant permissions. Multiple active keys may temporarily belong to the same principal to support safe rotation.

The current in-memory `ApiKeyRecord` is a bootstrap/testing implementation, not the target persistent identity store.

### 3. Separate principal scope from delegated human actor

For a service principal, ordinary execution is attributed to the application principal and its granted organization/workspace/project scope. It has no implied human `userId`.

If a service must execute on behalf of a human, RuntimeOS must receive a separately authenticated, verifiable delegation context from a trusted identity provider or token exchange. The gateway must validate issuer, audience, expiry, subject, tenant binding and permitted delegation before attaching a delegated actor to `AuthContext`.

A raw `tenant.userId` in the v1 request body is never proof of delegation. A service principal cannot gain user permissions by supplying a user ID. Without validated delegation, user-level scope and user-level authorization are unavailable.

### 4. Make authenticated context explicit

The target internal authentication context should carry, at minimum:

- `principalId` and `principalType`;
- authorized tenant scope;
- authorization assignments or a stable reference to them;
- authenticated credential/key ID;
- optional validated delegated actor (separate from the calling principal);
- authentication method and authentication time where needed for audit.

All execution routes continue to consume the same trusted context. ADR-0028's tenant-binding rule remains in force; the effective tenant is derived from the principal's grant and, where valid, narrowed by an authorized delegation. The request body cannot widen or switch either identity.

### 5. Keep application identity separate from provider credentials

A RuntimeOS application principal authenticates the caller to the gateway. It does not own or imply a provider API key. Provider credential ownership remains governed by the separate credential policy and tenant hierarchy.

The gateway must not treat a caller's RuntimeOS API key as a BYOK provider credential, and must not silently use platform provider spend merely because the caller is a service principal.

## Consequences

- RuntimeOS can authorize and audit backend applications without inventing human users for them.
- API-key rotation/revocation becomes independent of principal lifecycle and authorization.
- A consuming application can be granted a narrow project/workspace scope without receiving organization-admin rights.
- Human attribution is available only when supported by a validated delegation mechanism.
- The identity model can be shared by all RuntimeOS consumers; no MI-specific identity types or endpoints are introduced into the core gateway.
- Implementation requires a principal store, key store, principal-to-scope grants, authorization policy, and migration from configured `ApiKeyRecord` entries.
- Existing v1 request shape remains compatible. During transition, body tenant fields remain assertions under ADR-0028; they are not promoted to authentication claims.
- No public principal or key-management API should ship until the authorization matrix, key lifecycle, audit requirements and durable storage model are accepted.

## Alternatives considered

1. **Treat every API key as a service principal.** Rejected: key rotation would change identity and force permissions/audit references to follow credential lifecycle.
2. **Represent each application as a synthetic user.** Rejected: it pollutes human identity semantics and risks granting user-level behavior to non-human workloads.
3. **Trust `tenant.userId` for on-behalf-of execution.** Rejected: a caller-controlled body field is not an authenticated delegation.
4. **Use one shared organization-wide key for every application.** Rejected: it prevents least-privilege project-level authorization, per-application revocation and reliable attribution.
5. **Introduce consumer-specific principal types (for example, MI-specific identities).** Rejected: RuntimeOS must remain an independent inference gateway, not a domain-specific identity service.

## Follow-on decisions required

Before implementation, resolve:

1. The action/resource authorization matrix for user and application principals, including which roles are tenant-scoped and which actions require step-up authentication.
2. Whether delegated user identity is in Phase 1 or deferred until after service-principal authentication is durable.
3. Principal and key lifecycle APIs, including provisioning ownership and rotation/revocation behavior.
4. The durable principal/key/grant schema and migration path from environment-configured keys.

## Relationship to other decisions

- ADR-0001: additive evolution of the frozen v1 `core-contracts` contract.
- ADR-0009: constructor-injected API-key configuration is a temporary seam, not a persistent identity model.
- ADR-0028: authenticated identity remains the sole authority for effective tenant context.
- Phase 0 baseline: `docs/phase0/PHASE-0-CONTRACT-SECURITY-BASELINE.md`.

## Resolution

The open follow-on questions in this proposal are resolved by accepted [ADR-0036](0036-runtimeos-durable-foundations-identity-and-governance.md). ADR-0036 is the binding implementation decision and supersedes any conflicting provisional option in this historical proposal. This ADR is retained for context and rationale; implementation status is tracked separately in the RuntimeOS R-00–R-41 feature register.

## Implementation note — 2026-12-31

The R-04 implementation wires this model into the live RuntimeOS authentication path. `PostgresIdentityStore` is injected by both gateway-server and Vercel adapter composition roots; durable authentication is authoritative when configured. Principal UUID and principal type are database-immutable, application principals receive permission grants rather than human roles, and credentials are HMAC-verifier-backed, audience-bound, expiring and revocable. Principal disablement and grant revocation are checked against PostgreSQL on each authentication. See `docs/engineering/R-04-implementation-process.md` for the execution strategy, operator commands and CI evidence.
