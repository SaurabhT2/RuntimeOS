# R-02 — Durable credential store: implementation process

## Workspace continuity

Use the persistent named Vercel Sandbox `mcp-desktop-b6be35711450b6d0-s1` for RuntimeOS work. Resume this sandbox between sessions instead of provisioning a disposable replacement.

- Repository checkout: `/vercel/RuntimeOS`
- Repository: `https://github.com/SaurabhT2/RuntimeOS`
- Working branch: `main` (follow the repository's main-only operating rule)
- Region/resources: `iad1`, 2 vCPU, 4 GB RAM; persistent snapshots enabled
- Runtime label: Node 22. The resumed shell has reported Node `v24.22.3` and pnpm `9.15.9`; verify actual versions at session start.
- Resume using the named sandbox, then check `git status --short --branch`, `git rev-parse HEAD`, and the Node/pnpm versions before editing. Fetch `origin/main` and reconcile divergence; do not discard uncommitted work without inspection.

Vercel currently retains one automatic snapshot for 7 days. Sessions have a 30-minute maximum lifetime and may need resuming. This is not an indefinite backup guarantee; commit and push important work to GitHub.

## R-02 implementation decisions

- The gateway server reuses the PostgreSQL pool already created for the model registry and injects `PostgresCredentialStore` through the shared gateway-runtime bootstrap.
- Production defaults to PostgreSQL credential storage and requires Vault Transit configuration. Static AES is restricted to non-production; ephemeral encryption remains for the in-memory development store.
- Credential schema migration is explicit (`pnpm --filter @ai-gateway/gateway-server migrate:credentials`) and does not run during normal server startup.
- Migration `001_credentials` remains the original public-schema migration. Migration `002_credentials_lifecycle` moves the legacy table into the `runtimeos` schema without dropping encrypted rows, then adds expiry and revocation tombstones.
- CI seeds the legacy public-schema table and migration ledger to exercise the upgrade path, then runs the migration runner and a PostgreSQL integration test that checks legacy ciphertext survives.
- Revoked credentials remain as tombstones; expired and revoked credentials are unavailable for resolution or envelope rotation. PostgreSQL lookup/update predicates retain tenant scope and lifecycle guards.

## Validation procedure

Run from the repository root:

```bash
pnpm format:check
pnpm graph:check:ci
pnpm build
pnpm lint
pnpm typecheck
pnpm test:coverage
```

The PostgreSQL integration test is intentionally skipped when `DATABASE_URL` is absent. Treat the GitHub Actions PostgreSQL 16 service run as the authoritative integration evidence; do not report a skipped local test as a pass.

## Final evidence addendum — 2026-12-31

R-02 implementation was published as commit cbcaa25. GitHub Actions run #300 passed the repository acceptance path. Verified criteria included encrypted persistence, tenant ownership/isolation, compare-and-swap credential rotation, expiry, revocation, migration from the legacy public-schema credential table without losing encrypted rows, and persistence across separate processes.

Production configuration defaults to PostgreSQL-backed credentials and requires Vault Transit; static AES remains non-production only. The live Vault Transit smoke test is an external operational check and must not be reported as executed without an actual endpoint-backed run. This caveat does not erase the completed repository-level acceptance evidence.

For continuation in another agent window, follow docs/engineering/AUTONOMOUS-ROADMAP-WORK-HANDOFF.md.
