# R-34 — Deployment acceptance implementation process

## Acceptance scope

- Reproducible multi-stage gateway container build.
- Exact Node.js patch runtime pin on a fixed Debian release.
- Non-root runtime, read-only root filesystem, dropped capabilities and
  no-new-privileges.
- Private gateway listener behind a TLS-terminating reverse proxy.
- Runtime secret injection, readiness/liveness probes, smoke harness and
  immutable-image rollback procedure.
- CI image build, runtime identity inspection, Compose validation,
  disposable-service startup and operational smoke checks.

## Boundaries

PostgreSQL, Redis and Vault Transit remain externally provisioned.
CI cannot establish production DNS/certificate issuance, production
secret validity, real provider execution, production rollback or
environment-specific service availability. Those require evidence from
the actual deployed image digest. Vercel deployment acceptance is
separate and remains pending the previously recorded access date.

## Evidence

Implementation artifacts are introduced in the R-34 implementation
commit. Append exact-SHA workflow and container smoke evidence after CI
executes. Do not mark production deployment acceptance complete from
disposable CI services alone.
