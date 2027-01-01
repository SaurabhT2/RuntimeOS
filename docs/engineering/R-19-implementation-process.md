# R-19 Implementation and Validation Record

**Requirement:** Model access policy
**Status:** VERIFIED on GitHub main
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

The gateway accepts MODEL_ACCESS_POLICIES_JSON, validated at startup by the gateway-server Zod schema. Production identity mode sets requireModelAccessPolicy; absent policy entries do not grant unrestricted access. Policy changes currently require a gateway restart. A dynamic policy-management API and durable policy CRUD are not part of R-19.

See docs/release/DEPLOYMENT.md for the JSON contract and example.

## Local validation

- Policy Engine: 111 tests passed; 97.58% statements/lines.
- Gateway Runtime: 133 tests passed; 97.73% statements/lines.
- Gateway Server: 45 tests passed; 7 external PostgreSQL integration tests skipped; 90.79% statements/lines.
- Workspace Prettier, dependency graph (491 modules / 977 edges), lint, typecheck (58 tasks), build (32 tasks) and full test:coverage (55 tasks) passed.
- No production policy values were deployed.

## Publication gate

Do not mark R-19 verified until the implementation is committed to main and the full GitHub Actions workflow passes on that exact main commit.

### Example policy configuration

Set MODEL_ACCESS_POLICIES_JSON to a JSON array. A tenant baseline is mandatory; role and principal-specific entries only narrow it.

```json
[
  {
    "organizationId": "org-acme",
    "principalType": "application",
    "allowedModels": [{ "providerId": "ollama", "modelId": "qwen2.5:7b", "aliases": ["qwen-7b"] }]
  },
  {
    "organizationId": "org-acme",
    "principalType": "user",
    "allowedModels": [{ "providerId": "groq", "modelId": "llama-3.3-70b-versatile" }]
  },
  {
    "organizationId": "org-acme",
    "principalType": "user",
    "role": "member",
    "allowedModels": [{ "providerId": "ollama", "modelId": "qwen2.5:7b", "aliases": ["qwen-7b"] }]
  }
]
```

## GitHub main verification

- Published main commit: 056b5159d48e4b05a191adabafbbe9898c1acdb2.
- GitHub Actions workflow run #406: PASSED.
- Confirmed checks: format, build, dependency graph, lint, typecheck, full test with coverage, database migrations and live Vault Transit integration.
- Main-branch verification completed on 2027-01-01. Seven Gateway Server tests that require separate external PostgreSQL integration setup remained skipped; the workflow's database-backed migrations and Vault integration checks passed.
