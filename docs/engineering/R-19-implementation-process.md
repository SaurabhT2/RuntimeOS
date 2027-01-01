# R-19 Implementation and Validation Record

**Requirement:** Model access policy
**Status:** Implemented locally; awaiting publication and main-branch CI
**Baseline:** RuntimeOS main at c14a9408ee510a676d0cd2655375de1b805aaaf3 (R-18 verified)
**Date:** 2027-01-01

## Scope delivered

R-19 introduces a fail-closed model-access policy layer over the R-18 trusted principal and tenant authorization context.

- Tenant baseline allowlists are scoped by organization, with optional workspace and project narrowing.
- User policies can be narrowed by role (org_admin, workspace_admin, member).
- Application policies can be narrowed by immutable principal ID.
- Applicable tenant, role and principal rules are intersected. A narrower rule can restrict but cannot widen a broader grant.
- Provider/model identity is canonical and provider-scoped.
- Model aliases are separate grants. An allowed canonical model does not implicitly authorize its aliases.
- Explicit provider/model and provider/alias requests are checked before execution and cannot escape the allowlist.
- Automatic routing filters candidates through the same allowlist before scoring and plan assembly.
- Missing production policy configuration and unapproved automatic selections fail closed.
- Local/test bootstrap remains backward-compatible unless model access enforcement is explicitly required.

## Configuration

The gateway accepts MODEL_ACCESS_POLICIES_JSON, validated at startup by the gateway-server Zod schema. Production ide¶»§q«^