# ADR-0031: Explicit Credential Ownership and Provider-Spend Fallback Policy

**Status:** Accepted â€” resolved by [ADR-0036](0036-runtimeos-durable-foundations-identity-and-governance.md)
**Date:** 2026-12-14  
**Scope:** Credential resolution policy for tenant-owned BYOK credentials and platform-managed provider credentials.

## Context

RuntimeOS currently resolves credentials through a configured scope chain. The default ordering is most-specific first: user, project, workspace, organization, then platform. `DefaultResolutionChain` returns the first matching credential and short-circuits. `PlatformScopeResolver` supplies an environment-backed platform credential as the final fallback.

This is useful for a hosted gateway, but it does not express the caller's or tenant's intended spend ownership. A request that has no tenant-owned provider key can transparently use platform spend. There is no request/policy distinction between BYOK-required execution and execution where platform credentials are permitted. The resolver also returns the selected credential scope, but the public execution lifecycle does not yet persist a complete credential-owner attribution record.

The current `ExecuteRequest` contract is frozen and has no credential-ownership field. Credential resolution is an internal service seam, and a consumer-supplied request body must not be trusted to grant permission to spend platform funds.

## Proposed decision

### 1. Make credential ownership an explicit policy¶»§q«^