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

## CI validation evidence — 2027-01-02

- **Tested main commit:** `a402cb9aceae6dce547c67e8fdbd53fca7086e91`.
- **GitHub Actions:** [run #474 / ID 53308262809](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53308262809) passed on that exact SHA.
- All workflow steps passed: format, build, all four migration stages, Vault Transit setup, hardened image build, runtime identity check, Compose configuration validation, container startup/smoke, dependency graph, lint, typecheck, coverage tests, live Vault Transit integration and coverage upload.
- Container runtime inspection reported Node `26.15.1`, UID `1000` (non-root).
- Compose configuration validation passed.
- Container smoke results: `GET /live` 200 with exact `{"status":"alive"}`; `GET /ready` 200 with exact `{"status":"ready"}`; `GET /v1/health` 503 with `unhealthy` (valid when no provider credential is provisioned); unauthenticated `POST /v1/execute` 401; wrong-method `GET /v1/execute` 405; unknown route 404.
- Full workspace CI passed. The gateway-runtime suite reported 20 files / 154 tests passed. Other packages reported documented skips; no claim of repository-wide zero skips is made.

## Status boundary

R-34 is **CI_VALIDATED** for reproducible image construction, container hardening,
Compose syntax, disposable PostgreSQL/Redis-backed startup and operational
smoke behaviour. It is not production-deployment VERIFIED: no customer
hostname, live provider execution, production Vault identity, production
external-service health, public certificate issuance or actual rollback was
exercised. Record those separately against the deployed image digest.
