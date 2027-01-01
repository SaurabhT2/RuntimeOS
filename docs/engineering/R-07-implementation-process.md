# R-07 — Secret manager integrations: implementation process

**Updated:** 2027-01-01  
**Repository:** SaurabhT2/RuntimeOS  
**Requirement:** Wire a managed secret/key service into production credential encryption and fail startup when it cannot be used.  
**Status:** VERIFIED — production composition root is fail-closed; Vault Transit live integration, least-privilege policy, key rotation/rewrap and full repository CI passed.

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
3. A service-backed Vault Transit integration test runs in CI against a disposable Vault dev server. The dedicated workflow step runs Vitest directly after the coverage pipeline so Turbo's strict environment filtering cannot silently skip the integration. The test uses a generated least-privilege token restricted to encrypt/decrypt for the configured key; it verifies that this token cannot rotate the key, then uses a separate CI admin token for rotation. It also verifies readiness, envelope encryption/decryption, decryption of an envelope created before rotation, rewrapping under the new version and decryption after rewrap. Both temporary tokens are masked before being propagated to subsequent steps.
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

## 6. Final validation and publication evidence

- **Implementation commit:** a1fca6807825b65c684d79061599893353c3c306.
- **GitHub Actions:** [run #353](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53102126994) passed end-to-end. Formatting, build, all migrations, dependency graph, lint, typecheck, full test-with-coverage, dedicated live Vault Transit integration and coverage upload all succeeded.
- **Live Vault evidence:** the dedicated integration test executed 1 test and passed. It used a generated least-privilege token; encrypt/decrypt succeeded, key rotation with that token was denied, admin rotation succeeded, the old envelope remained decryptable, and rewrap/decrypt under the new key version succeeded.
- **Coverage nuance:** the regular Turbo coverage task reports the one environment-gated live Vault test as skipped because strict environment filtering excludes the dynamically generated token. The dedicated direct-Vitest workflow step then executes that exact live test with the generated credentials; its result is a separate required CI step, not inferred from the coverage run.
- **Credential handling:** CI generates both Vault tokens per run, masks them before propagation, and uses an isolated disposable Vault dev server. No production Vault endpoint, production secret or production infrastructure was changed.
- **Local evidence:** credential-resolver focused tests 188 passed / 1 live-service skip; gateway-server focused tests passed; workspace format, graph (455 modules / 921 dependencies), build, lint, typecheck and full tests passed. Local coverage alone is not authoritative because the sandbox has no Redis service.
- **Vercel checks:** runtime-os-gateway and runtime-os-runtime-studio both SUCCESS for the implementation commit.
- R-07 is VERIFIED at the repository and CI acceptance level. Production deployment still requires an operator-provided Vault endpoint, narrowly scoped token, Transit key and historical key-version retention policy. AWS KMS, Azure Key Vault and GCP KMS adapters are not shipped; the provider-neutral adapter interface is the extension seam.
