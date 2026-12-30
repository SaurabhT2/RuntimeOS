# ADR-0030: Default-Deny Authorization by Action, Resource and Principal

**Status:** Accepted — resolved by [ADR-0036](0036-runtimeos-durable-foundations-identity-and-governance.md)
**Date:** 2026-12-14  
**Scope:** Authorization policy for inference execution, tenant administration, credentials, gateway keys, usage and audit resources.

## Context

RuntimeOS currently authenticates gateway API keys into an `AuthContext` containing tenant, role and a masked key ID. The declared roles are `org_admin`, `workspace_admin` and `member`. The middleware explicitly does not implement the RBAC policy-check step; roles are identity metadata only.

ADR-0029 proposes first-class user and application principals. The authorization model must therefore distinguish:

- a human principal with a tenant-scoped role assignment;
- an application/service principal with explicit workload permissions;
- a validated delegated human actor, when present;
- the resource and tenant scope against which an action is evaluated.

A role name alone is not sufficient authorization. Every protected action must be checked against the authenticated principal, the target resource, its tenant ancestry, and any applicable policy. A known resource ID must never allow a caller to cross tenant boundaries.

## Proposed decision

### 1. Use default-deny authorization

Every management or data-access route must declare an action and resource type. Authorization succeeds only when an explicit policy grants the action for the authenticated principal within the target resource's authorized scope.

Missing policy, unknown role, unknown resource scope, disabled principal, revoked key, or unresolved tenant ancestry results in denial. Do not infer permissions from possession of a valid API key.

Inference execution is a separately granted action. Authentication alone does not imply that a principal may execute every task, use every provider, consume platform-funded credentials, or exceed tenant budgets.

### 2. Human role matrix

The following is the proposed baseline for human principals. "Own" means resources directly owned by the authenticated user and still within the user's granted tenant scope.

| Action                                             | org_admin                          | workspace_admin                          | member                                               |
| -------------------------------------------------- | ---------------------------------- | ---------------------------------------- | ---------------------------------------------------- |
| Execute inference                                  | Granted within organization policy | Granted within assigned workspace policy | Granted only within assigned project/workspace scope |
| Read own execution history                         | Granted                            | Granted                                  | Granted                                              |
| Read organization usage and spend                  | Granted for organization           | Denied                                   | Denied                                               |
| Read workspace usage and spend                     | Granted                            | Granted for assigned workspace           | Denied                                               |
| Read own usage                                     | Granted                            | Granted                                  | Granted                                              |
| Manage organization policy and provider allowlists | Granted                            | Denied                                   | Denied                                               |
| Manage workspace policy within organization limits | Granted                            | Granted for assigned workspace           | Denied                                               |
| Manage project configuration                       | Granted                            | Granted within assigned workspace        | Denied by default; may be granted separately         |
| Create/rotate/revoke organization gateway keys     | Granted                            | Denied                                   | Denied                                               |
| Create/rotate/revoke workspace-scoped gateway keys | Granted                            | Granted within assigned workspace        | Denied                                               |
| Manage organization provider credentials           | Granted                            | Denied                                   | Denied                                               |
| Manage workspace provider credentials              | Granted                            | Granted within assigned workspace        | Denied                                               |
| Read organization audit records                    | Granted                            | Denied                                   | Denied                                               |
| Read workspace audit records                       | Granted                            | Granted within assigned workspace        | Denied                                               |
| Manage principals and role assignments             | Granted within organization        | Denied by default                        | Denied                                               |
| Platform operator actions                          | Denied                             | Denied                                   | Denied                                               |

An organization administrator is not a platform administrator. Platform operations require a separate platform-operator identity and control plane, outside tenant role inheritance.

### 3. Application/service principal permissions

Application principals do not inherit human roles. They receive explicit workload grants, scoped to the narrowest required organization/workspace/project boundary.

Proposed permission families:

- `inference.execute`: execute only the enabled task classes and approved routes for the granted scope.
- `usage.read_own`: read usage attributed to that application principal.
- `execution.read_own`: read execution records created by that principal.
- `credential.resolve`: use eligible credentials through RuntimeOS resolution policy; never read or export secret material.
- `credential.manage`: not granted to applications by default; requires a separately approved automation use case and narrowly scoped provider/scope permissions.
- `gateway_key.manage`, `policy.manage`, `principal.manage`, `audit.read`: denied by default. Administrative automation requires explicit, auditable grants and must not be inferred from `inference.execute`.

Application permissions must be independent of the API key used to authenticate. Multiple keys for one principal share the principal's grants; revoking one key does not change the principal's permissions.

### 4. Resource-scope rules

- Organization resources require an organization grant.
- Workspace resources require the matching organization and workspace grant.
- Project resources require the matching organization, workspace and project grant.
- User-owned resources require a validated user principal or a validated delegated actor, plus the resource's tenant ancestry.
- A narrower resource grant does not authorize its parent or sibling resources.
- An organization-level role may inherit downward only for actions explicitly marked as inheritable.
- Resource identifiers are selectors, never proof of authorization.
- Cross-tenant resource lookup should return a non-enumerating denial response.

### 5. Delegation and audit

A service principal's permission is evaluated as the service principal's permission. A validated delegated user may add a user-specific constraint or attribution, but does not silently replace the calling application principal.

Audit each authorization decision with principal ID/type, optional delegated actor, action, resource type and opaque resource ID, effective tenant scope, policy/grant identifier, decision, reason code and timestamp. Do not log API secrets or provider credentials.

## Consequences

- Route handlers and service methods need explicit action/resource declarations.
- Authorization logic remains outside the inference orchestrator; execution receives a trusted, already-authorized context.
- Management APIs cannot be exposed merely because authentication middleware is present.
- Tests must cover both allowed and denied cases, including cross-tenant IDs, sibling resources, disabled principals, missing grants, and delegated-user spoofing.
- Role and permission changes must be auditable and take effect according to a defined cache invalidation/revocation policy.
- The matrix is a starting baseline. Product/security review must settle any intentionally broader member or application permissions before implementation.

## Alternatives considered

1. **Authentication-only access for all routes.** Rejected: a valid key does not imply administrator authority.
2. **One global administrator role for all tenants and platform operations.** Rejected: it collapses tenant and platform trust boundaries.
3. **Give application principals the `member` role.** Rejected: a workload identity is not a human and needs explicit machine permissions.
4. **Allow all organization roles to inherit every action downward.** Rejected: inheritance must be action-specific; administrative powers should not spread implicitly.
5. **Authorize by resource ID alone.** Rejected: identifiers are caller-controlled selectors and are not grants.

## Follow-on decisions required

1. Confirm the proposed human role matrix and whether members may manage project-local resources.
2. Decide whether delegated execution is included in the first durable identity release or deferred.
3. Define policy evaluation order, deny overrides, grant expiry and revocation/cache invalidation.
4. Define separate platform-operator identity, approval and audit requirements.
5. Specify machine-readable action/resource identifiers and the policy storage schema.

## Relationship to other decisions

- ADR-0028: authenticated tenant context is authoritative.
- ADR-0029: defines application/service principals and separates principal identity from API-key credentials.
- ADR-0009: current constructor-injected API key list is a temporary configuration seam.
- Phase 0 baseline: `docs/phase0/PHASE-0-CONTRACT-SECURITY-BASELINE.md`.


## Resolution

The open follow-on questions in this proposal are resolved by accepted [ADR-0036](0036-runtimeos-durable-foundations-identity-and-governance.md). ADR-0036 is the binding implementation decision and supersedes any conflicting provisional option in this historical proposal. This ADR is retained for context and rationale; implementation status is tracked separately in the RuntimeOS R-00–R-41 feature register.
