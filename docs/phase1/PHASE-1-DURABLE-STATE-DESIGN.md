# Phase 1 — Durable State and Key-Management Design

**Status:** Design baseline only. No database, cloud, KMS, or deployment target has been selected or provisioned.  
**Depends on:** Phase 0; ADR-0022 (budget durability) and ADR-0026 (spend-recording scope) accepted; ADR-0029/0030/0031 remain proposed where identity, authorization, and credential ownership affect persistence semantics.  
**Scope:** Durable adapters and production composition boundaries for credentials, model catalog, budget ledger, and encryption/key management.

## 1. Objective

Replace process-local state in production without rewriting the existing domain interfaces or moving application workflows into RuntimeOS. Local in-memory implementations remain useful for tests and explicitly local development. A production profile must not silently start with ephemeral credentials, encryption keys, budget state, or model state.

This phase is an additive persistence/composition change. It does not select a cloud vendor, provision infrastructure, publish management APIs, or change the v1 execution contract.

## 2. Source-verified current seams

| Capability        | Existing seam                                                                                            | Current default / gap                                                                                        |
| ----------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| BYOK credentials  | `CredentialStore`: `put`, `getById`, `findByScope`, `delete`                                             | `InMemoryCredentialStore`; row-level scope filtering already exists.                                         |
| Secret encryption | `CredentialEncryptor` supports sync or async `encrypt`/`decrypt`; legacy `Encryptor` remains synchronous | AES-256-GCM and provider-neutral `EnvelopeEncryptor` exist; bootstrap still defaults to a process-local key. |
| Model catalog     | `ModelStore`: `get`, `upsert`, `list`, `delete`                                                          | `InMemoryModelStore` behind `DefaultModelRegistry` and its TTL cache.                                        |
| Budget spend      | `BudgetLedger`: `recordSpend`, `getSpend`                                                                | `InMemoryBudgetLedger`; process restart loses spend and concurrent writes are not coordinated.               |
| Composition       | `bootstrap()` plus `BootstrapOverrides`                                                                  | Credential store and encryptor can now be injected; defaults remain in-memory plus a generated key.          |

Keep these interfaces as compatibility seams unless a demonstrated correctness requirement makes an additive interface extension necessary.

## 3. Target adapter boundaries

Implement production adapters in infrastructure-facing packages or a dedicated persistence package, not in the domain packages that own the interfaces. The composition root selects implementations and passes them into existing constructors.

- **Credential adapter:** durable encrypted rows, exact scope/provider lookup, tenant-scoped predicates on every read, lifecycle timestamps, and concurrency-safe uniqueness for the active credential at a scope/provider key. A separate `RotatableCredentialStore` capability now defines compare-and-swap ciphertext replacement without breaking the existing `CredentialStore` interface.
- **Model adapter:** durable provider/model descriptors with deterministic upsert semantics. Model reads remain behind `ModelRegistry`; its TTL cache must not become the source of truth.
- **Budget adapter:** durable spend events and atomic reservation/commit semantics. A read-then-write implementation of the current `recordSpend/getSpend` interface alone is not sufficient to enforce hard concurrent limits; add an explicit reservation contract only through an approved ADR and compatible migration.
- **Key management:** the additive `KeyEncryptionProvider` and `EnvelopeEncryptor` boundary now implements per-secret random DEKs, AES-256-GCM payload encryption, key ID/version metadata, and DEK rewrapping. Persist the serialized envelope; keep KEKs outside the database. No cloud KMS adapter is implemented or selected. Historical key versions must remain unwrap-capable until all dependent envelopes are migrated.

The adapters must not introduce imports from gateway runtime into domain packages. Domain packages must not depend on a concrete SQL driver, cloud SDK, or deployment provider.

## 4. Data and transaction requirements

### Credentials

- Persist immutable credential identity, provider, owner scope, full tenant attribution, ciphertext, key version, status, created/updated timestamps, and rotation metadata.
- Enforce tenant scope in the query predicate, then retain resolver-level tenant verification as a second isolation layer.
- Use a unique constraint for the active scope/provider/scope-identifier tuple; define rotation overlap explicitly before enabling multiple active versions. Envelope rewrap uses compare-and-swap against the previously read ciphertext so a stale worker cannot overwrite a concurrent credential update.
- Never return ciphertext or plaintext from public management responses. Never log either.
- Credential ownership/fallback behavior is governed by ADR-0031, not inferred from database lookup order.

### Budget and usage

- Record append-oriented spend events with tenant, provider/model, request/idempotency reference, amount, currency, cost basis, usage source, and timestamp.
- Distinguish provider-reported usage/cost from RuntimeOS estimates; do not silently promote estimates to billed actuals.
- Define reservation, settlement, release, duplicate-delivery, timeout, and reconciliation behavior before hard-cap enforcement.
- Ensure two concurrent executions cannot both consume the same remaining budget based on stale reads. Use a transaction/locking or atomic conditional-write strategy appropriate to the selected store.
- Preserve ADR-0026's currently accepted spend-recording scope; streaming accounting remains a separately tracked gap until decided.

### Model catalog

- Use a stable unique key on provider/model.
- Make upsert idempotent and validate descriptors at the boundary.
- Treat the database as source of truth; cache invalidation must work across instances or rely on a bounded TTL with a documented staleness envelope.
- Keep secrets and tenant-specific credentials out of model descriptors.

## 5. Production bootstrap and failure policy

Introduce an explicit runtime persistence profile (for example, `development` versus `production`) rather than relying on whether optional environment variables happen to exist. `BootstrapOverrides` now accepts injected `CredentialStore` and `CredentialEncryptor` implementations, and the credential registration/read path awaits either synchronous or asynchronous encryptors. This is an adapter-injection seam, not production enforcement: bootstrap still selects ephemeral defaults when no overrides are supplied.

Production startup must fail closed when:

- a required durable adapter is missing;
- a generated or process-local encryption key is selected;
- key version/material cannot be resolved;
- migrations are incompatible or incomplete;
- a required shared-state dependency is unavailable.

In-memory adapters may be selected only by an explicit local/test profile. Tests should continue to inject in-memory implementations directly. Do not make production silently fall back to in-memory state during database/KMS outages.

Health reporting should distinguish liveness from readiness and expose dependency health without disclosing connection strings, key identifiers that are sensitive, or secrets.

## 6. Migration and verification plan

1. Preserve the existing `CredentialStore` contract and synchronous `Encryptor` compatibility; the async-capable `CredentialEncryptor` contract and bootstrap injection seam are implemented. Freeze migration ownership before selecting infrastructure.
2. Add schema migrations with tenant-scope indexes, uniqueness constraints, foreign-key strategy, and rollback guidance.
3. Implement credential adapter and integration tests for cross-tenant negative lookups, scope precedence, duplicate writes, deletion, compare-and-swap key rotation, and restart durability. The provider-neutral rotation service and in-memory CAS implementation now have regression tests; durable CAS semantics remain to be implemented by the selected adapter.
4. Implement model adapter and tests for idempotent upsert, list/get consistency, concurrent updates, and multi-instance cache staleness.
5. Decide and implement budget reservation semantics before claiming hard budget enforcement; test concurrent reservations, idempotency, settlement/release, and reconciliation.
6. Implement a real key-provider adapter and rotation tests, including ciphertext encrypted under old key versions. The provider-neutral envelope primitive and test-double rotation coverage now exist; production key wrapping remains outstanding.
7. Add production bootstrap validation and tests proving that missing durable dependencies fail startup.
8. Run multi-instance integration tests against the selected database/key provider before production certification.

## 7. Decisions required before infrastructure implementation

The following are genuine deployment/product choices and must not be guessed:

- **Database target and ownership:** managed PostgreSQL, self-hosted PostgreSQL, or another durable store; region, backup/restore, retention, and operational owner.
- **Key-management target:** managed KMS/HSM, cloud secret manager, or externally managed envelope-key service; key ownership, rotation cadence, recovery, and access policy.
- **Budget semantics:** whether hard limits require pre-execution reservations in the first durable release, and how estimated versus provider-reported cost is settled.
- **Credential lifecycle semantics:** approval of ADR-0031, including whether multiple active credential versions are permitted during rotation.
- **Principal and authorization schema:** approval of ADR-0029 and ADR-0030 before adding principal foreign keys or public credential-management operations.

Until these choices are approved, work can safely proceed on adapter contracts, migration-neutral tests, production-profile validation, and provider-neutral key interfaces; provisioning or wiring a real external service cannot.

## 8. Explicit non-goals

- No production database or KMS provisioning.
- No reuse of an unrelated connected Supabase project without explicit authorization.
- No public credential, tenant, usage, or administration API in this phase.
- No change to task-oriented v1 execution request/response semantics.
- No MI-specific persistence model or business workflow.
- No production deployment or changes to `main`.
