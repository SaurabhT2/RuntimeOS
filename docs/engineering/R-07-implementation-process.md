# R-07 — Secret manager integrations: implementation process

**Updated:** 2027-01-01  
**Repository:** SaurabhT2/RuntimeOS  
**Requirement:** Wire a managed secret/key service into production credential encryption and fail startup when it cannot be used.  
**Status:** IMPLEMENTED_UNVERIFIED — implementation and focused local tests pass; final service-backed GitHub Actions evidence is pending.

## 1. Initial audit and actual gap

The repository already had most of the core primitives:

- KeyEncryptionProvider was a provider-neutral wrap/unwrap contract.
- EnvelopeEncryptor generated a fresh 256-bit DEK per secret, encrypted the payload with AES-256-GCM, and stored the wrapped DEK and key-version metadata in a versioned envelope.
- VaultTransitKeyEncryptionProvider implemented Vault Transit encrypt/decrypt, HTTPS enforcement, namespace support and redacted errors.
- server-config.ts selected Vault Transit for PostgreSQL credential storage in production and rejected static AES or incomplete Vault configuration.
- apps/gateway-server/src/index.ts already constructed the Vault provider and injected the envelope encryptor into the shared runtime.

The material acceptance gap was that the composition root trusted configuration presence. It did not prove that the Vault endpoint was reachable, the token had the required permissions, or the named Transit key could actually encrypt and decrypt. A production process could therefore progress into bootstrap and listen with a broken key-management dependency.

## 2. Implemented design

### Vault readiness preflight

Added VaultTransitKeyEncryptionProvider.verifyAvailability(). It generates a random 256-bit probe DEK, performs a real Transit wrap and unwrap, compares the result with timingSafeEqual, and clears both probe and unwrapped buffers in a finally block. It never logs or returns key material.

The gateway production composition root now awaits this check before bootstrap() and before opening the HTTP listener. Missing configuration fails in the synchronous config loader; an unreachable Vault, invalid token, missing key or insufficient encrypt/decrypt permission fails the asynchronous preflight. The existing top-level startup handler exits non-zero and closes the database pool. There is no local/static fallback in production.

### Provider-neutral envelope encryption

The existing KeyEncryptionProvider contract remains the abstraction boundary. EnvelopeEncryptor is independent of Vault and keeps the persisted envelope format stable. Vault Transit is the shipped managed-key adapter and the production-selected implementation. Future AWS KMS, Azure Key Vault or GCP KMS adapters can implement the same wrap/unwrap contract without changing credential rows or the envelope format. Those cloud-specific adapters are not claimed as shipped.

### Production security and key lifecycle

- Production PostgreSQL credential storage requires VAULT_ADDR, VAULT_TOKEN and VAULT_TRANSIT_KEY_NAME.
- Production Vault endpoints must use HTTPS. VAULT_ALLOW_INSECURE_HTTP=true is accepted only outside production.
- Static AES is a non-production compatibility option only; ephemeral encryption is not a production fallback.
- The gateway token should have only update on transit/encrypt/<key> and transit/decrypt/<key>; production must not use a Vault root token.
- Envelopes persist Vault key name/version metadata. Historical key versions must remain decryptable until their envelopes have been rewrapped.

## 3. Validation strategy

1. Unit tests prove wrap/unwrap, namespace propagation, HTTPS enforcement, key-name/version binding, malformed responses, transport failures, HTTP errors and token redaction.
2. Readiness tests prove a successful real wrap/unwrap path and fail-closed behavior on transport/key-service failure.
3. A service-backed Vault Transit integration test runs in CI against a disposable Vault dev server. The test uses a generated least-privilege token restricted to encrypt/decrypt for the configured key; it verifies that this token cannot rotate the key, then uses a separate CI admin token for rotation. It also verifies readiness, envelope encryption/decryption, decryption of an envelope created before rotation, rewrapping under the new version and decryption after rewrap.
4. Server configuration tests prove production requires Vault, rejects static AES, rejects partial/invalid Vault configuration and disallows HTTP in production.
5. The full repository format, graph, build, lint, typecheck and coverage workflow must pass. The Vault integration test must execute in CI, not be skipped.

The local Vercel sandbox does not expose Docker, so the live Vault service test is intentionally supplied by GitHub Actions rather than represented as a local pass.

## 4. Files changed

- packages/credential-resolver/src/vault-transit.ts
- packages/credential-resolver/test/vault-transit.test.ts
- apps/gateway-server/src/index.ts
- .github/workflows/ci.yml
- packages/credential-resolver/README.md
- apps/gateway-server/README.md
- docs/release/DEPLOYMENT.md

## 5. Scope boundary and external evidence

R-07 supplies a production-wired Vault Transit adapter and a generic key-encryption-provider extension point. It does not claim concrete AWS KMS, Azure Key Vault or GCP KMS adapters. It does not claim a production Vault endpoint was configured or smoke-tested; CI uses an isolated disposable Vault dev server and proves the real Transit API contract. A production deployment must still provide its own Vault endpoint, narrowly scoped token, Transit key and retained key-version policy. No production secrets, infrastructure or deployments are changed by this requirement.

## 6. Local evidence before final CI

- Credential resolver focused tests: 188 passed, 1 live-Vault integration test skipped because the local sandbox has no Vault service.
- Gateway server focused tests passed.
- Full workspace build, lint, typecheck, formatting and dependency graph checks passed (455 modules / 921 dependencies, no violations). The full local test suite passed with its service-dependent integration skips. The local full coverage command remains blocked by the two Redis-backed reliability tests being skipped (44 passed / 2 skipped; 86.36% function coverage against the 90% threshold); GitHub Actions supplies Redis and is the authoritative coverage run.
- Prettier check and git diff --check passed.
- GitHub Actions service-backed Vault Transit validation remains pending; do not mark VERIFIED until it executes and passes.
