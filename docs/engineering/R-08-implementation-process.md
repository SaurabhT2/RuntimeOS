# R-08 â€” Runtime configuration control

## Requirement and closure boundary

R-08 requires validated, versioned and auditable runtime configuration; safe activation and rollback; consistent production sourcing across gateway hosts; and no insecure production fallback.

## Implemented architecture

- `PostgresVersionedConfigStore` is the authoritative production `ConfigSource` for both `apps/gateway-server` and `apps/vercel-adapter` through the shared `gateway-runtime` bootstrap override.
- Candidate payloads are validated with `gatewayConfigSchema` before they are persisted. Invalid candidates never receive a version.
- Version rows are append-only. PostgreSQL triggers reject updates and deletes to both version and audit-event history.
- Activation and rollback run as one PostgreSQL statement under a per-config-key advisory transaction lock. The statement updates the active pointer and appends an event with actor, summary, previous version and target version atomically.
- Unknown versions and blank actor/summary metadata are rejected.
- Both production composition roots require PostgreSQL configuration storage and fail before serving traffic if the migration/event schema or an operator-approved active version is missing. They do not fall back to a file or process defaults.
- Candidate publication does not activate the candidate. Activation and rollback are separate, explicitly attributed operations.
- Running gateway instances load the active version at bootstrap. After act¶»§q«^