# ADR-0029: First-Class Application and Service Principals

**Status:** Accepted â€” resolved by [ADR-0036](0036-runtimeos-durable-foundations-identity-and-governance.md)
**Date:** 2026-12-14  
**Scope:** Gateway authentication identity, tenant attribution and delegated execution identity.

## Context

RuntimeOS is intended to be an independently consumable inference gateway. Its callers will include backend services and applications, not only individual human users. Meeting Intelligence is one example of a consuming application, but the identity model must remain application-neutral.

The current middleware resolves an API key directly to `{ tenant, role, keyId }`. The configured `ApiKeyRecord` stores the raw API key, tenant and role. There is no stable principal identifier or principal type. The v1 `ExecuteRequest.tenant` contains `organizationId`, optional `workspaceId`, `projectId` and `userId`, but no application/service identity.

This conflates three different concepts:

1. **Principal:** the human or non-human identity that is authorized to call RuntimeOS.
2. **Credential:** the API key or other authentication material proving possession of that identity.
3. **Tenant scope:** the organization/workspace/project boundary within which the principal is allowed to act.

A backend application cannot safely be represented as a human `userId`. Conversely, a service principal must not be allowed to assert an arbitrary human user in the request body and thereby obtain that user¶»§q«^