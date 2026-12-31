# R-04 â€” Application/service identity: implementation process

**Updated:** 2026-12-31  
**Repository:** `SaurabhT2/RuntimeOS`  
**Requirement:** Application/service identity â€” service principals with immutable IDs, lifecycle and scoped credentials.  
**Status before CI:** Implemented; awaiting PostgreSQL integration evidence in CI.

## 1. Initial audit and actual gap

R-04 was not a greenfield identity-store task. The repository already contained `PostgresIdentityStore` and migration `001_principals_and_gateway_keys.sql`, but the store was disconnected from the active authentication path. `AuthMiddleware` still authenticated only the startup-configured `apiKeys` map, and `bootstrap()` did not receive a durable identity dependency. The store's existence and SQL-mock unit tests therefore did not prove that service identities could authenticate real gateway requests.

The acceptance target was to connect the durable identity model to every execution host and route, preserve explicit tenant scope, provide a safe operator provisioning/rotation path, and prove lifecycle behavior against PostgreSQL rather than only mocks.

## 2. Implemented design

### Principal and grant identity

- Principal IDs are database-generated UUIDs. Migration `002_principal_lifecycle_guards.sql` prevents updates to both `principal_id` and `principal_type`.
- User and application principals remain distinct. Application principals cannot receive human role grants; they require explicit permission grant¶»§q«^