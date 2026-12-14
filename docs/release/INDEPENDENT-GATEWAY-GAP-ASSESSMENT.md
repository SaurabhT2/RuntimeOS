# RuntimeOS Independent Inference Gateway — Baseline Gap Assessment

**Assessment date:** 2026-12-13  
**Repository:** SaurabhT2/RuntimeOS  
**Branch assessed:** main  
**Baseline commit:** 7983c94fe4f78b687671b28be25bbd880d278aa4  
**Document status:** Initial source inspection; runtime/provider certification remains outstanding.

## 1. Executive assessment

RuntimeOS already has a substantial provider-agnostic execution foundation: task-oriented contracts, a shared gateway runtime, provider SDK, Groq and NVIDIA NIM adapters, model registry, credential resolution, policy and strategy routing, retry/circuit-breaker/health components, SSE streaming, telemetry abstractions, pipeline orchestration, and budget governance.

It is **not yet an independently production-ready multi-tenant inference gateway**. The largest gaps are missing production implementations and control-plane surfaces behind existing interfaces:

1. No durable database, KMS, or shared operational-state adapters are shipped.
2. BYOK is a resolver/storage abstraction, not a complete authenticated credential-management service; the default composition root uses in-memory storage and generates an encryption key at startup.
3. Authentication exists, but RBAC/action authorization and runtime API-key lifecycle management are absent.
4. Only Groq and NVIDIA NIM are real provider adapters; OpenAI, Anthropic and Gemini are not implemented.
5. Public request/response contracts and provider SDK require a capability audit against multimodal, explicit-model, structured-output, tool-use and execution-control requirements.
6. Usage/cost accounting and budget governance are incomplete as production economics: the ledger is in-memory, budget provider exclusion is not enforced, and the published gateway server does not expose budget configuration.
7. Provider cancellation does not propagate end-to-end; multi-instance rate limits, cache, circuit-breaker and health state are not shared.
8. Evidence is limited to repository tests and CI; no live frontier-provider, load, security, KMS or multi-instance validation is evidenced here.

**Recommendation:** Preserve existing package boundaries. Close durable persistence/security foundations and establish a versioned public execution contract before adding more providers. Do not rewrite the orchestrator or Strategy Layer.

## 2. Evidence and verification boundary

Inspected the main tree, root README, architecture specification, engineering blueprint, known-limitations register, gateway-server and Vercel adapter documentation, gateway-runtime composition root, provider SDK, Groq/NIM adapters, credential-resolver, model-registry and budget-governance documentation/source.

Main points to commit 7983c94fe4f78b687671b28be25bbd880d278aa4 (2026-07-23). The latest Actions run returned for that exact commit is CI run 14, completed successfully. The repository reports nine runs total; the preceding eight runs shown in history failed. No run against a commit later than the current main SHA was present in the queried Actions history. This assessment did not execute the test suite locally or make live provider calls.

Status definitions:

- **Implemented and verified:** source and relevant tests/CI evidence inspected; verification is limited to the named scope.
- **Implemented, not independently verified:** implementation exists, but required runtime/integration/security evidence was not available.
- **Partially implemented:** a foundation exists but required production behavior or surfaces are missing.
- **Designed, not implemented:** target is documented, with no implementation found.
- **Missing architectural capability:** required capability is not represented adequately in the current implementation.
- **Production blocker:** cannot safely claim production readiness until closed.

## 3. Prioritised gap matrix

| Domain                                  | Current evidence / status                                                                                                                                                         | Gap against independent gateway mandate                                                                                                                                                                                                                                                            | Priority |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Core execution and package boundaries   | **Implemented and verified (repository scope).** Task-oriented ExecuteRequest, ProviderAdapter, shared gateway-runtime, orchestrator and HTTP composition roots exist with tests. | Public contract needs a compatibility extension for explicit model pinning, app identity, richer multimodal payloads, structured schema constraints, cancellation and richer normalized execution metadata. Do not break the frozen v1 contract.                                                   | P0       |
| Provider abstraction                    | **Implemented, limited.** Provider SDK interface and conformance harness exist; Groq and NVIDIA NIM adapters implement it.                                                        | Expand conformance for real adapter edge cases and capability-specific behavior. Existing harness documentation explicitly defers several wire-level edge cases.                                                                                                                                   | P1       |
| Frontier providers                      | **Designed, not implemented.** Groq/NIM only; Mock is test-only.                                                                                                                  | OpenAI, Anthropic Claude and Google Gemini adapters absent; Azure OpenAI, Bedrock and generic OpenAI-compatible endpoint also absent.                                                                                                                                                              | P1       |
| Credential resolver / BYOK              | **Partially implemented.** Scope resolution for user/project/workspace/org/platform, AES-256-GCM data encryption, audit events and tenant-isolation tests exist.                  | Default bootstrap constructs InMemoryCredentialStore and AesGcmEncryptor(generateEncryptionKey()); no persistent store/KMS is wired. A fresh process key is not a durable key-management strategy. No public credential registration/rotation/revocation API or live provider-key validation flow. | P0       |
| Tenant authentication and authorization | **Partially implemented.** API-key authentication resolves tenant context and role.                                                                                               | RBAC is not enforced; gateway API keys are startup environment configuration with no runtime lifecycle/API. Need service/application identities, tenant-admin boundaries and fine-grained authorization.                                                                                           | P0       |
| Model registry                          | **Partially implemented.** Descriptor schema, query API, cache and in-memory store exist.                                                                                         | No durable registry backend or shared invalidation; model seed includes placeholder NIM identifiers. No verified live model/capability catalog lifecycle.                                                                                                                                          | P1       |
| Routing and policy                      | **Partially implemented.** Policy Engine and opt-in Strategy Layer provide task/capability/profile/cost-oriented decisions.                                                       | Need explicit-model constraints, provider/model allow/deny policies, region/data-residency constraints, BYOK-aware eligibility, and explainable decision output validated end-to-end. Existing ADRs record unconsumed config and Runtime Profile read-site gaps.                                   | P1       |
| Reliability                             | **Partially implemented.** Retry, circuit breaker, timeout, health and failover components exist.                                                                                 | Circuit breaker and health state are in-memory; rate limiting and cache are per-process. Provider cancellation is not propagated through the adapter contract; timeout may stop waiting without aborting the underlying call.                                                                      | P0       |
| Streaming                               | **Implemented, limited.** SSE endpoint and stream manager exist.                                                                                                                  | Cancellation is cooperative; failover after first emitted chunk is intentionally terminal; no WebSocket. Validate lifecycle and client disconnect behavior under real hosting/load.                                                                                                                | P1       |
| Usage and cost                          | **Partially implemented.** Provider usage/cost normalization and a budget ledger/enforcer foundation exist; successful non-cache-hit execute calls are wired to spend recording.  | No durable ledger, no public usage API, no comprehensive billing-grade cost reconciliation. Streaming accounting scope is not equivalent to execute accounting. Distinguish estimates from provider-reported billing.                                                                              | P0       |
| Budget governance                       | **Partially implemented.** Shadow/enforcing modes and cumulative logic exist.                                                                                                     | In-memory ledger is non-durable; forcedProviderExclusion is computed but not applied to live routing; gateway-server environment configuration does not expose budget policy/enforcement settings.                                                                                                 | P0       |
| Telemetry and audit                     | **Partially implemented.** Structured logging, trace/metric abstractions and credential audit events exist.                                                                       | No default OTel exporter/provider registration; traces/metrics are inert until deployment wiring is supplied. Audit persistence/retention and operator access controls need a production implementation.                                                                                           | P1       |
| Deployment                              | **Implemented, operationally limited.** Node/container server and Vercel adapter share the same runtime.                                                                          | Vercel is bounded by function duration and per-warm-instance state; container deployment needs shared state and persistent services for horizontal scale. TLS is external.                                                                                                                         | P0       |
| Public developer interface              | **Partially implemented.** REST execution, SSE, pipeline and health routes plus examples/Runtime Studio exist.                                                                    | No generated OpenAPI contract; no supported SDK release; credential, usage and model/task discovery endpoints absent.                                                                                                                                                                              | P1       |
| Plugin/extension ecosystem              | **Designed/partially implemented.** Plugin framework exists and is tested in isolation.                                                                                           | Plugin framework is not constructed or invoked by the running gateway. Not a blocker for the first independent release unless external plugin execution is declared a release requirement.                                                                                                         | P2       |

## 4. Production blockers to close before a multi-tenant release

### P0-A — Durable persistence and key management

- Introduce production implementations behind existing CredentialStore, ModelStore, BudgetLedger and configuration interfaces.
- Use durable PostgreSQL for tenant configuration, credentials metadata/ciphertext, model registry and budget ledger.
- Introduce a KMS/envelope-encryption abstraction with stable key wrapping and rotation; do not persist data encrypted under a per-process generated key.
- Add Redis or equivalent shared operational state for rate limits, response-cache coordination, circuit-breaker state and health state where cross-instance consistency is required.
- Keep in-memory adapters for tests/local development only and make production startup fail closed if unsafe adapters are selected.

### P0-B — Identity and tenant authorization

- Define organization/workspace/project/user/application/service identity semantics and tenant hierarchy.
- Add persistent gateway client/service credentials, rotation/revocation and hashed-at-rest key storage.
- Enforce role/permission checks at route/action boundaries, not merely attach a role to AuthContext.
- Test cross-tenant reads/writes and privilege escalation across every management endpoint.

### P0-C — BYOK lifecycle

- Add authenticated create/list/validate/rotate/revoke/status APIs.
- Validate keys through the appropriate provider adapter without introducing provider SDK dependencies into the credential-resolver package.
- Store only encrypted secrets; ensure no plaintext in API responses, logs, traces or audit payloads.
- Add provider credential health, last-validated metadata and safe rotation semantics.

### P0-D — Reliability and economic correctness

- Add an end-to-end AbortSignal/cancellation contract through gateway, orchestrator, adapter and HTTP/SSE lifecycle.
- Move shared operational state out of process memory.
- Make budget ledger durable and concurrency-safe; close the provider-exclusion routing gap and expose safe policy configuration.
- Define consistent usage accounting for non-streaming and streaming execution, with estimated vs provider-reported usage/cost explicitly distinguished.

## 5. Architectural decisions required before implementation

| Decision                            | Recommended direction                                                                                                                                                                     | Why it matters                                                                                                      |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Public contract evolution           | Preserve /v1; add a versioned /v2 canonical contract or additive fields only where backward compatibility is demonstrable. Keep task policy and explicit model pinning as separate modes. | Prevents the task-oriented API from becoming provider-specific while allowing callers to pin a model when required. |
| Durable system of record            | PostgreSQL for tenant, credential metadata/ciphertext, model registry, policies, usage and budget ledger.                                                                                 | One durable authority for security-sensitive and financial-adjacent state.                                          |
| Shared operational state            | Redis-compatible shared backend for rate-limit counters, cache coordination, health/circuit-breaker state and short-lived execution coordination.                                         | Required for safe multi-instance operation; do not use Redis as the authoritative budget ledger.                    |
| Key management                      | KMS-backed envelope encryption via an interface; development-only local key adapter.                                                                                                      | Supports stable decryption, rotation and separation of duties. Exact KMS vendor is a deployment decision.           |
| Credential precedence               | Explicit, documented precedence with owner attribution and policy override; never silently fall back from a caller-mandated BYOK key to platform spend.                                   | Prevents unexpected billing ownership and credential boundary violations.                                           |
| Model routing                       | Hard constraints first (tenant allowlist, region, modality, context, key availability); soft scoring second (quality, latency, cost, health).                                             | Ensures optimization cannot violate security or caller constraints.                                                 |
| Provider SDK evolution              | Keep provider adapters isolated; add capabilities and conformance cases incrementally.                                                                                                    | Avoids a provider-specific core and preserves current adapters.                                                     |
| Vercel vs container                 | Keep Vercel as a lightweight deployment target; treat containerized Node service as the reference for long-running/high-concurrency production.                                           | Function duration and instance-local memory make Vercel unsuitable as the sole horizontal-scale guarantee.          |
| RuntimeOS vs workflow orchestration | Keep RuntimeOS responsible for bounded inference executions/jobs only; consumer applications retain durable business workflows.                                                           | Maintains the application/platform boundary in the mandate.                                                         |

## 6. Smallest dependency-aware implementation sequence

1. **M0 — Contract and security baseline:** map current Zod contracts, identity scopes, public routes and ADR conflicts; decide additive v1 vs v2. Add compatibility and threat-model tests before changing runtime behavior.
2. **M1 — Persistence and key-management ports:** implement PostgreSQL-backed credential/model/config/budget stores and KMS envelope encryption. Keep current interfaces and in-memory test doubles.
3. **M2 — Identity, RBAC and BYOK management API:** persistent application/service keys, authorization policy, credential CRUD, live validation, rotation/revocation and audit persistence.
4. **M3 — Reliability shared state:** shared rate limiting, cache, circuit breaker and health; end-to-end cancellation and multi-instance tests.
5. **M4 — Provider ecosystem:** OpenAI, Anthropic and Gemini adapters, each passing an expanded common conformance suite; then Azure OpenAI, Bedrock and generic OpenAI-compatible endpoints.
6. **M5 — Routing, metering and governance:** capability-aware hard constraints, explainable route decisions, durable usage/cost accounting and concurrency-safe budget enforcement; close provider exclusion and streaming accounting gaps.
7. **M6 — Independent release:** generated OpenAPI, SDK/client examples, container deployment, Vercel validation, security/load tests, operational runbooks and release checklist.

This sequence deliberately moves persistence and tenant security ahead of adding providers: provider adapters are low-risk to add once the execution contract is stable, but a public multi-tenant gateway must not expose BYOK or usage surfaces before durable isolation and authorization exist.

## 7. Acceptance gates

- [ ] Production startup uses durable stores and KMS-backed encryption; no process-local production credential key.
- [ ] Tenant/service identity, RBAC and management API authorization tests pass, including negative cross-tenant tests.
- [ ] BYOK create/validate/rotate/revoke lifecycle passes provider-specific tests; no secret leakage in logs/traces/API.
- [ ] OpenAI, Anthropic and Gemini pass the same provider conformance suite and live sandbox smoke tests.
- [ ] Routing obeys hard constraints and emits an explainable decision record.
- [ ] Rate limiting, circuit breaking, health state and cache behavior are correct across multiple instances.
- [ ] Cancellation reaches the provider transport and terminates resource consumption.
- [ ] Usage is attributable to tenant/application/credential owner; estimated cost is never presented as actual billing.
- [ ] Budget ledger is durable and concurrency-safe; provider exclusions are enforced.
- [ ] Vercel and container deployment tests pass; container path is independently deployable.
- [ ] OpenAPI is generated from the same Zod contracts; public API and SDK documentation are current.
- [ ] Security, load, recovery and operational tests pass; no production deployment occurs without explicit approval.

## 8. Explicit non-goals

RuntimeOS must not absorb Meeting Intelligence or other consumer-specific workflows, domain prompts, application data models, context-learning systems, user-facing product features or durable business-process orchestration. The first consumer is an integration test of platform independence, not the architectural center.

## 9. Source references

- README.md — current v1.2 scope, packages, routes and release caveats.
- docs/architecture/architecture-spec.md — target platform architecture.
- docs/architecture/engineering-blueprint.md — implemented EM-0 through EM-11 build sequence.
- docs/release/KNOWN_LIMITATIONS.md — authoritative documented limitations through v1.2.
- packages/gateway-runtime/src/bootstrap.ts — actual production composition root and current in-memory adapter construction.
- packages/credential-resolver/README.md and src/encryption.ts — BYOK/storage/encryption boundary.
- packages/providers/provider-sdk/src/provider-adapter.ts and src/conformance.ts — adapter contract and conformance scope.
- packages/budget-governance/README.md and docs/adr/0022-budget-ledger-durability-and-precedence.md — budget persistence and enforcement gaps.
- docs/adr/0025-budget-enforcer-provider-id-and-exclusion-gap.md — provider exclusion gap.
- .github/workflows/ci.yml and Actions run 14 — CI pipeline and latest run observed for baseline SHA.
