# RuntimeOS 90% Maturity Programme

**Status:** Baselined programme plan; implementation and evidence audit not yet complete  
**Target:** Raise RuntimeOS from an estimated 60% baseline to at least 90% maturity  
**Canonical tracker:** This document is the shared source of truth for scope, workstream IDs, sequencing, acceptance criteria and progress updates across ChatGPT sessions.  
**Branch policy:** `main` is the only permitted working branch. All RuntimeOS planning, implementation, tests and progress updates are committed directly to `main`. Do not create feature, fix, assessment, plan or release branches. Keep production configuration, production data and deployments unchanged unless explicitly authorized.

## 1. Programme objective

Evolve RuntimeOS from an AI Gateway into a governed, application-agnostic AI execution operating system. Applications (including Meeting Intelligence, BrandOS and IntelligenceOS) use one stable execution contract. RuntimeOS owns provider/model adapters, model selection, execution policy, identity enforcement, reliability, cost/usage governance and execution telemetry.

RuntimeOS must not absorb durable organizational knowledge, domain reasoning or business workflows owned by IntelligenceOS and BusinessOS.

## 2. Baseline and scoring rules

The previously discussed **60% overall maturity is an estimate**, not a measured code-completion or test-coverage result. Workstream estimates below are planning baselines and must be reconciled against repository evidence before being treated as verified.

| Workstream                                 | Planning baseline | Target | Gap to target |
| ------------------------------------------ | ----------------: | -----: | ------------: |
| Durable infrastructure and shared state    |               25% |    95% |         70 pp |
| Identity, service principals and RBAC      |               35% |    95% |         60 pp |
| Application contract and SDK               |               35% |    95% |         60 pp |
| Secrets and credential lifecycle           |               35% |    90% |         55 pp |
| Provider and model adapter ecosystem       |               45% |    95% |         50 pp |
| Governance and policy enforcement          |               45% |    95% |         50 pp |
| Explicit selection and intelligent routing |               50% |    95% |         45 pp |
| Multi-tenant and application isolation     |               50% |    95% |         45 pp |
| Budget, usage and cost governance          |               60% |    95% |         35 pp |
| Observability and auditability             |               65% |    95% |         30 pp |
| Reliability and execution recovery         |               65% |    95% |         30 pp |
| Multi-step and agent execution foundations |               65% |    90% |         25 pp |

**Scoring policy**

- Overall maturity is a weighted programme score, not the arithmetic average of feature percentages. Weights must be fixed during the initial evidence audit and then remain stable.
- Implementation and validation are separate measures. A feature cannot be marked complete based only on code presence, documentation, an interface seam or a passing unit test.
- Each item must have repository path(s), branch/PR/commit, test or runtime evidence, owner, dependencies and acceptance criteria.
- Status values: `NOT_STARTED`, `IN_PROGRESS`, `IMPLEMENTED_UNVERIFIED`, `VERIFIED`, `BLOCKED`, `DEFERRED`.
- No percentage is increased without evidence. If evidence is missing, mark `UNKNOWN / AUDIT_REQUIRED`, not complete.
- A verified item requires implementation wired into the running composition root, relevant automated tests, security/policy checks where applicable, and documented runtime/deployment evidence.

## 3. Work breakdown and acceptance criteria

### Wave 0 — Evidence baseline and architecture reconciliation

| ID    | Item                                     | Acceptance criteria                                                                                                                                    | Initial status |
| ----- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| R-00  | Establish authoritative feature register | Audit all items below against main and open PRs; record exact branch, commit, paths, tests, implementation %, validation %, dependencies and evidence. | AUDIT_REQUIRED |
| R-00A | Reconcile existing PRs                   | Review PR #6 and PR #7, their current heads and CI; identify reusable changes and overlap. Do not merge automatically.                                 | AUDIT_REQUIRED |
| R-00B | Reconcile architecture contract          | Record ADR for application-selected model vs RuntimeOS automatic model selection; define backward-compatible versioning and policy precedence.         | IMPLEMENTED_UNVERIFIED |

### Wave 1 — Durable infrastructure and security foundations

| ID   | Item                          | Acceptance criteria                                                                                                                              | Initial status |
| ---- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| R-01 | Durable model registry        | Production-capable persistent store, migrations, model/provider versioning, safe updates and restart persistence.                                | AUDIT_REQUIRED |
| R-02 | Durable credential store      | Encrypted persistent storage, tenant ownership, rotation, revocation and migration tests.                                                        | AUDIT_REQUIRED |
| R-03 | Shared distributed state      | Shared rate-limit, circuit-breaker, provider-health and cache state; multi-instance consistency tests.                                           | AUDIT_REQUIRED |
| R-04 | Application/service identity  | Service principals with immutable IDs, lifecycle and scoped credentials.                                                                         | AUDIT_REQUIRED |
| R-05 | RBAC and authorization        | Enforced role/scope/resource checks on every protected route and operation; deny-by-default tests.                                               | AUDIT_REQUIRED |
| R-06 | Tenant/application isolation  | Organization/workspace/project/application/user scope binding; cross-tenant negative tests for execute, stream, pipeline, credentials and usage. | AUDIT_REQUIRED |
| R-07 | Secret manager integrations   | Pluggable Vault/cloud KMS/secret-manager implementation selected for deployment; no plaintext secrets in app config/logs.                        | AUDIT_REQUIRED |
| R-08 | Runtime configuration control | Validated, versioned, auditable configuration with safe rollout/rollback and no insecure fallback in production profile.                         | AUDIT_REQUIRED |

### Wave 2 — Common application contract and universal inference

| ID   | Item                                   | Acceptance criteria                                                                                                                                              | Initial status |
| ---- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| R-09 | Canonical execution contract           | Versioned request/response/error schema supports task/capability, context, constraints, explicit model request, automatic selection, tenant and caller identity. | AUDIT_REQUIRED |
| R-10 | RuntimeOS client SDK                   | Typed client with auth, timeout, streaming, cancellation, error mapping, request IDs and telemetry; documented app integration.                                  | AUDIT_REQUIRED |
| R-11 | Ollama provider adapter                | Implements ProviderAdapter, health check, generation/chat and streaming as supported; adapter conformance passes.                                                | NOT_STARTED    |
| R-12 | Qwen model registration                | Qwen variants registered with capabilities, limits, parameters, local runtime constraints and availability; no Qwen-specific app plumbing.                       | NOT_STARTED    |
| R-13 | Explicit model selection               | Caller can request an approved model/model alias; policy validates entitlement, availability and constraints before execution.                                   | NOT_STARTED    |
| R-14 | Automatic model selection              | RuntimeOS selects provider/model from task, capability, policy, health, cost and constraints when caller omits model.                                            | AUDIT_REQUIRED |
| R-15 | Capability/model registry completeness | Registry captures modalities, context limits, structured output, tools, streaming, embeddings and supported parameters as applicable.                            | AUDIT_REQUIRED |
| R-16 | Provider discovery and conformance     | Health/capability checks and shared conformance suite cover all adapters, including failure and streaming cases.                                                 | AUDIT_REQUIRED |
| R-17 | Additional provider adapter path       | Documented, tested adapter authoring contract and at least one independently implemented adapter beyond current shipped adapters.                                | AUDIT_REQUIRED |

### Wave 3 — Governance and cost controls

| ID   | Item                                 | Acceptance criteria                                                                                                                 | Initial status |
| ---- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| R-18 | Policy enforcement engine            | Enforced policy decision at execution boundary; explicit deny reasons and default-deny behaviour.                                   | AUDIT_REQUIRED |
| R-19 | Model access policy                  | Tenant/application/role-specific allowlists, model aliases and explicit-model request checks.                                       | NOT_STARTED    |
| R-20 | Capability access policy             | Capability-level grants and restrictions; requested capability is not treated as authorization.                                     | AUDIT_REQUIRED |
| R-21 | Credential ownership/fallback policy | Explicit ownership hierarchy, permitted fallback rules and audit trail; no cross-tenant credential fallback.                        | AUDIT_REQUIRED |
| R-22 | Budget enforcement configuration     | Enforcing mode configurable through supported deployment composition roots; fail closed when durable ledger is required but absent. | AUDIT_REQUIRED |
| R-23 | Budget action routing                | Alert, block, downgrade and provider-switch actions have observable effects on actual execution and tests.                          | AUDIT_REQUIRED |
| R-24 | Persistent usage accounting          | Durable usage/cost ledger keyed by tenant, application, model, provider and request; reconciliation and idempotency.                | AUDIT_REQUIRED |
| R-25 | Usage/reporting APIs                 | Authenticated and authorized usage/reporting endpoints with pagination, filtering and tenant isolation.                             | AUDIT_REQUIRED |

### Wave 4 — Reliability, observability and operational readiness

| ID   | Item                        | Acceptance criteria                                                                                                                             | Initial status |
| ---- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| R-26 | Provider cancellation       | AbortSignal or equivalent reaches provider work; cancellation tests prove underlying work stops where provider supports it.                     | AUDIT_REQUIRED |
| R-27 | Execution lifecycle         | Durable or explicitly bounded lifecycle states, request correlation, terminal state and idempotency semantics.                                  | AUDIT_REQUIRED |
| R-28 | Retry and recovery          | Retry classification, backoff, deadlines and recovery tested under transient/permanent provider faults.                                         | AUDIT_REQUIRED |
| R-29 | Distributed resilience      | Shared circuit breaker and provider health state validated across multiple instances.                                                           | AUDIT_REQUIRED |
| R-30 | Streaming failure semantics | Cancellation, disconnect, pre-first-chunk failover and post-first-chunk terminal errors documented and tested.                                  | AUDIT_REQUIRED |
| R-31 | Execution audit trail       | Trace links caller, policy decision, selected model/provider, credential reference, usage, outcome and correlation IDs without leaking secrets. | AUDIT_REQUIRED |
| R-32 | OpenTelemetry exporters     | Configured production exporters for traces, metrics and logs with service/resource attributes and sampling policy.                              | AUDIT_REQUIRED |
| R-33 | Operational API and OpenAPI | Versioned OpenAPI spec, health/readiness semantics and operational endpoints; auth scopes documented and tested.                                | AUDIT_REQUIRED |
| R-34 | Deployment acceptance       | Reproducible container/deployment profile, TLS boundary, secret injection, health checks, rollback and smoke tests.                             | AUDIT_REQUIRED |

### Wave 5 — Advanced execution foundations and application acceptance

| ID   | Item                              | Acceptance criteria                                                                                                                                                                                  | Initial status |
| ---- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| R-35 | Multi-step orchestration          | Sequential and conditional steps share the governed execution path; per-step policy and budgets enforced.                                                                                            | AUDIT_REQUIRED |
| R-36 | Agent execution primitives        | Standard agent/task envelope, lifecycle, bounded execution and trace propagation; no business-domain logic in RuntimeOS.                                                                             | AUDIT_REQUIRED |
| R-37 | Governed tool invocation          | Tool registry, capability grants, input/output validation, timeouts and auditable authorization at invocation.                                                                                       | AUDIT_REQUIRED |
| R-38 | Execution checkpoints/recovery    | Checkpoint and resume semantics for eligible long-running workflows with idempotency and tenant isolation.                                                                                           | AUDIT_REQUIRED |
| R-39 | Plugin-system integration         | Existing plugin framework wired into runtime composition with lifecycle, permissions, isolation and conformance tests.                                                                               | AUDIT_REQUIRED |
| R-40 | Meeting Intelligence integration  | MI Meeting QA uses RuntimeOS SDK/contract; Ollama/Qwen inference is mediated by RuntimeOS; no direct provider-specific inference integration remains in MI QA. Regression and end-to-end tests pass. | NOT_STARTED    |
| R-41 | Application integration reference | At least two distinct application clients use the same contract and governance path; one is MI and the second is a small reference client.                                                           | NOT_STARTED    |

## 4. Delivery sequence and exit gates

1. **Gate A — Baseline trustworthy:** R-00 through R-00B complete. Existing PRs reconciled; score weights frozen; no duplicate work.
2. **Gate B — Secure foundations:** R-01 through R-08 meet acceptance criteria. Production profile has no silent in-memory or generated-secret fallback.
3. **Gate C — Application-agnostic inference:** R-09 through R-17 complete. Ollama/Qwen and current providers use the same adapter contract; explicit and automatic model selection both work.
4. **Gate D — Enforced governance:** R-18 through R-25 complete. RBAC, model/capability policies and budgets are demonstrably enforced.
5. **Gate E — Operable execution:** R-26 through R-34 complete. Multi-instance, cancellation, audit, telemetry and deployment evidence exist.
6. **Gate F — Application acceptance:** R-35 through R-41 complete or any deferred items explicitly excluded from the 90% score with rationale and risk acceptance.

The 90% programme exit requires:

- At least 90% weighted maturity using the frozen weights.
- All P0 security and application contract items verified.
- No critical/high security gap left unmitigated.
- Ollama/Qwen adapter and at least one application integration verified.
- Durable state and production-safe secret management in the target deployment profile.
- CI green on the final candidate branch and integration smoke-test evidence.
- Remaining below-target items documented with owners, dependencies and explicit deferral rationale.

## 5. Cross-session operating protocol

At the beginning of every RuntimeOS work session:

1. Read this file from `main` before proposing work.
2. Read the latest tracker/status update and linked PRs/commits referenced here.
3. Select the next item whose dependencies are verified complete.
4. Do not re-score completed items; inspect only when new code, failing evidence or a changed acceptance criterion warrants it.
5. Update this document in the same commit as the implementation or evidence change on `main`.

For every item update, append a dated entry to the **Progress log** containing: item ID, previous/new status, implementation %, validation %, branch, commit SHA/PR, test commands/results, runtime evidence and next dependency. Never overwrite historical evidence.

If two chat sessions work concurrently, they must claim distinct item IDs, coordinate ownership of tracker sections, and commit directly to `main` sequentially. Never create parallel branches or PRs for RuntimeOS work.

## 6. Current repository context to reconcile (not completion claims)

- Main release documentation describes v1.2.0 / EM-0 through EM-11 with Groq and NVIDIA NIM adapters, strategy layer, sequential pipeline and budget governance.
- Known limitations document records in-memory model/credential/config stores, single-process state, RBAC not enforced, API keys startup-configured, missing secret-manager adapters, cancellation limitations, missing OpenAPI and reporting routes, and budget action/configuration caveats.
- PR #6 (`assessment/independent-inference-gateway-baseline`) is merged into main. Its tenant-binding and credential-envelope changes are integrated; this does not complete service-principal identity, the full authorization matrix, credential ownership/fallback policy, durable adapters or production KMS.
- PR #5 (`feature/saurabh-ai-dynamic-orchestrator`) and PR #7 (`feat/runtimeos-governance-hardening`) were closed without merging; their selected useful changes were ported to main, including the agent registry, orchestration planning contracts, tests, ADRs, durable-ledger interface and fail-closed bootstrap guard. The durable-ledger interface/guard is not a production durable ledger.
- The nine audited stale non-main branches were deleted by the repository owner on 2026-12-30. A subsequent `git fetch origin --prune` and remote branch inventory confirmed that only `main` remains.
- Local `main` was fast-forwarded from `7983c94` to `7544b5b7d8833248651645ffc5477f9bf8aa9992` (173 commits; 75 files changed in the update range). The local working tree had one untracked `docs.zip`; it was not part of the repository update.
- Current commit CI run 52799235926 is reported as failed. The job-log download was unavailable during this audit, so the failure cause is UNKNOWN; do not classify it as a code/test failure or as infrastructure-only until the logs or a fresh run establish the cause.
- PR descriptions and selective ports are not proof of end-to-end completion. Credit implementation only where current-main source and tests support it; credit validation only where current-commit CI or runtime evidence supports it.

## 7. Progress log

| Date       | Item(s)            | Change                                                                                                            | Branch / PR / commit                                              | Evidence                                                                                                                                                                                                                                | Updated by |
| ---------- | ------------------ | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| 2026-12-30 | Programme baseline | Created canonical 90% programme plan; all item-level completion statuses require evidence audit.                  | main                                                              | Canonical plan committed to main; no implementation claims.                                                                                                                                                                             | ChatGPT    |
| 2026-12-30 | R-00A              | PR #6 merged; useful PR #5 and #7 changes selectively ported to main; PRs #5/#7 closed; all nine stale branches deleted. | main / PR #5, #6, #7 / `7544b5b7d8833248651645ffc5477f9bf8aa9992` | Owner-confirmed deletion output plus remote branch inventory show only `main`; local fetch/prune and fast-forward synchronized 173 commits.                                                                                              | ChatGPT    |
| 2026-12-30 | R-00              | Began evidence reconciliation against current main; no revised maturity score issued yet.                         | main / `7544b5b7d8833248651645ffc5477f9bf8aa9992`                | Source inspection confirms agent-registry and DAG plan-validation packages/tests are present; authenticated tenant binding is implemented; proposed ADRs 0029–0032 are not accepted decisions; model/credential/budget stores and resilience state still have in-memory defaults; RBAC, OpenAPI, usage API, KMS and distributed state remain gaps. CI run 52799235926 failed; job logs unavailable, cause unknown. | ChatGPT    |

## 7.1 Current-main evidence audit — 2026-12-30

**Audit reference:** `main` at `7544b5b7d8833248651645ffc5477f9bf8aa9992`.

**Scoring integrity note:** The original 60% was explicitly an estimate. The baseline table did not freeze numeric workstream weights, and no reproducible item-level scoring register existed. Therefore, a mathematically comparable revised overall percentage cannot yet be claimed. Do not silently invent weights or backfill a precise historical score. R-00 must first establish item-level acceptance-criterion scoring and record the weighting method before publishing a revised headline percentage. Until then, implementation and validation are tracked separately, and unknown evidence stays unknown.

| Workstream | Current-main evidence observed | Material remaining gaps | Audit state |
|---|---|---|---|
| Durable infrastructure and shared state (R-01–R-03) | Storage interfaces and in-memory model, credential, budget, cache, circuit-breaker and health implementations exist. Durable-ledger injection/fail-closed guard exists. | No production database/KMS/Redis adapters or multi-instance consistency evidence; default bootstrap remains in-memory for key state. | IN_PROGRESS |
| Identity, service principals and RBAC (R-04–R-05) | API-key authentication and authenticated tenant binding are implemented; tenant-binding tests exist. ADRs 0029 and 0030 describe proposed principal/RBAC targets. | Stable principal lifecycle, hashed/revocable runtime credentials, delegated identity and default-deny action/resource authorization are not implemented. | IN_PROGRESS |
| Application contract and SDK (R-09–R-10) | Shared core contracts and common gateway composition root exist. | Frozen v1 contract lacks the full proposed explicit model and principal identity surface; a complete typed client SDK with cancellation and documented integration is not evidenced. | IN_PROGRESS |
| Secrets and credential lifecycle (R-02, R-07, R-21) | Envelope encryption, credential scope resolution, audit events and rotation foundations are implemented and tested. | Durable encrypted store, external KMS/secret-manager adapters, live provider-key validation and fully enforced credential ownership/fallback policy remain open. ADR-0031 is proposed. | IN_PROGRESS |
| Provider and model adapter ecosystem (R-11–R-12, R-15–R-17) | Provider SDK and conformance harness exist; Groq and NVIDIA NIM adapters have conformance tests. | Ollama adapter and Qwen registrations are not evidenced; no additional production provider adapter; live provider conformance and full capability catalog need verification. | IN_PROGRESS |
| Governance and policy enforcement (R-18–R-20) | Policy Engine, strategy layer and tenant binding exist. | Authenticated identity is not yet governed by full RBAC; model and capability access grants/default-deny enforcement are incomplete. ADR-0030 is proposed. | IN_PROGRESS |
| Explicit selection and intelligent routing (R-13–R-14) | Task/capability-aware automatic routing, scoring, policy and fallback planning exist. | Explicit hard provider/model pinning and authorization constraints are not implemented; ADR-0032 is proposed. Automatic-routing behavior still needs current-commit verification. | IN_PROGRESS |
| Multi-tenant and application isolation (R-04, R-06) | Request tenant scope is resolved from authenticated context and mismatched body assertions are rejected. | First-class application principals and cross-tenant negative tests across every route/resource remain to be evidenced. | IN_PROGRESS |
| Budget, usage and cost governance (R-22–R-25) | Budget enforcer, policies, threshold actions and spend-recording hook exist; fail-closed guard requires durable ledger for enforcing mode. | Default ledger is in-memory; app deployment configuration does not expose full budget settings; switch-provider action has a documented routing gap; durable usage/reporting APIs are absent. | IN_PROGRESS |
| Observability and auditability (R-31–R-33) | Structured logging, telemetry abstractions, audit logger and request-level components exist. | No default OpenTelemetry exporters; end-to-end execution audit correlation is incomplete; OpenAPI and authenticated usage/operational APIs are not evidenced. | IN_PROGRESS |
| Reliability and execution recovery (R-26–R-30) | Retry, timeout, circuit-breaker, health and SSE streaming components/tests exist. | Provider cancellation does not reach underlying work; circuit-breaker/health/rate-limit/cache state is process-local; durable lifecycle/checkpoint semantics and multi-instance validation remain absent. | IN_PROGRESS |
| Multi-step and agent execution foundations (R-35–R-41) | Sequential pipeline is wired through the common execution orchestrator; new agent registry, manifests, DAG plan contracts, validation and tests are present. | New DAG package is planning/validation foundation, not proof of a complete multi-agent runtime executor; governed tool invocation, checkpoint/resume and plugin-host integration remain incomplete; MI and second-client acceptance evidence is not established. | IN_PROGRESS |

### Validation boundary at this audit

- Source and test-file presence were inspected on the audited main commit for representative critical paths. This is repository evidence, not proof that every test passed.
- The current commit's GitHub Actions run 52799235926 is marked failed. The job-log artifact could not be retrieved, so the failure cause is unresolved.
- Earlier CI run #178 passed on parent commit `0f21f47`; it is not validation of current main `7544b5b`.
- Vercel checks for the current commit were reported successful, but deployment checks do not replace unit, integration, security, provider, load or multi-instance validation.
- No production KMS/database/Redis deployment, live frontier-provider qualification, load test, cross-tenant security test campaign or MI application acceptance evidence was established by this source audit.

### Next audit actions

1. Complete the R-00 item-level register for R-01 through R-41 with exact source paths, acceptance criteria, implementation score, validation score and evidence links.
2. Resolve/fetch the failed current-commit CI evidence and run the full local verification suite against this exact SHA.
3. Establish and record reproducible workstream weights before calculating a revised overall score; preserve the old 60% as a historical estimate, not a measured comparator.
4. Reconcile all documented known limitations against current source, especially ADR-0029 through ADR-0032, budget routing, runtime configuration and plugin integration.

## 8. Non-goals and architecture boundaries

- RuntimeOS is not the system of record for organizational knowledge or business context.
- RuntimeOS does not own domain-specific agent reasoning, business workflows or application UI.
- Applications do not embed provider credentials or provider-specific inference clients for governed inference.
- Model requests from applications are requests, not authorization grants; RuntimeOS policy remains authoritative.
- Do not enable production budget enforcement until a durable ledger is injected and tested.


## 9. Authoritative feature register — 2026-12-30

**Register baseline:** `main` at `b1336f9cd6aa30a82602a15b6cc247ed2bb13511` (latest recorded code and tracker updates).  
**Code evidence baseline:** Runtime source inspected through `b1336f9cd6aa30a82602a15b6cc247ed2bb13511`; latest CI run `52805785356` is queued without a runner assignment.  
**CI evidence:** Push run `52803476773`, job `163446673764` (“Lint, typecheck, test, build”) is `failure`. GitHub job-log retrieval returned 404/BlobNotFound. Cause remains UNKNOWN. No current-main test pass is claimed.

### 9.1 Scoring rubric

Scores are deliberately coarse and acceptance-criterion based; they are not test-coverage percentages.

- **Implementation:** 0 = absent; 25 = design/interface or isolated foundation only; 50 = meaningful partial implementation; 75 = substantial implementation with material acceptance gaps; 100 = all stated acceptance criteria implemented and wired.
- **Validation:** 0 = no relevant automated or runtime evidence located; 25 = relevant test code exists but no successful current-baseline run is established; 50 = relevant automated tests passed on the audited commit; 75 = integration/security/deployment evidence also established; 100 = all required production acceptance evidence established.
- **Status:** `NOT_STARTED` = no substantive implementation; `IN_PROGRESS` = partial implementation; `IMPLEMENTED_UNVERIFIED` = implementation appears complete but acceptance evidence is insufficient; `VERIFIED` = acceptance criteria and required evidence met; `BLOCKED` = dependent decision or prerequisite prevents completion; `DEFERRED` = explicitly excluded with accepted rationale.
- A 25 validation score means **test source exists**, not that the test passed. Since the current CI run failed and its logs are unavailable, no row is assigned 50 or higher validation in this baseline.
- The percentages below are conservative audit estimates against each item's stated acceptance criteria. They must be revised only when new source or execution evidence changes the assessment.

### 9.2 Item-level register (all 42 IDs)

| ID | Work item | Status | Impl. | Valid. | Current-main evidence (source; tests) | Gap / next acceptance action |
|---|---|---:|---:|---:|---|---|
| R-00 | Authoritative feature register | IMPLEMENTED_UNVERIFIED | 100% | 25% | This register; roadmap and evidence audit; current CI run 52803476773 failed | Confirm owner assignments and restore a green CI run; retain as the source of truth for all subsequent updates. |
| R-01 | Durable model registry | IN_PROGRESS | 50% | 25% | `packages/model-registry/src/store/model-store.ts`, `postgres-model-store.ts`, `registry.ts`; migration `packages/model-registry/migrations/001_model_registry.sql`; tests `model-store.test.ts`, `postgres-model-store.test.ts`, `registry.test.ts` | Only the interface and in-memory implementation are shipped. Add production DB adapter, migrations, version-safe writes and restart-persistence tests. |
| R-02 | Durable credential store | IN_PROGRESS | 65% | 25% | `packages/credential-resolver/src/store/credential-store.ts`, `postgres-credential-store.ts`, `sources/db-secret-source.ts`, `envelope-encryption.ts`, `vault-transit.ts`, `rotation.ts`; migrations `001_credentials.sql`; credential-store/envelope/isolation/rotation/PostgreSQL/Vault tests | Encryption, tenant-scoped lookup and rotation foundations exist; storage is in-memory. Add durable encrypted adapter, migrations, revocation and restart tests. |
| R-03 | Shared distributed state | IN_PROGRESS | 25% | 25% | `packages/middleware/src/rate-limit.ts`, `cache.ts`; `packages/reliability/src/circuit-breaker.ts`, `health-monitor.ts`; corresponding middleware/reliability tests | State is process-local. Add shared backend adapters for rate limits, cache, breaker and provider health; prove consistency across two or more instances. |
| R-04 | Application/service identity | IN_PROGRESS | 50% | 25% | `packages/middleware/src/auth.ts`, `identity-store.ts`, `types.ts`; migration `packages/middleware/migrations/001_principals_and_gateway_keys.sql`; ADR-0029 resolved by ADR-0036; auth/identity-store tests | API-key-to-tenant/role authentication exists, but no stable principal ID/type or principal lifecycle. Implement application/service principals, scoped credentials, rotation and revocation. |
| R-05 | RBAC and authorization | IN_PROGRESS | 50% | 25% | `packages/middleware/src/auth.ts` (`authorize`), `pipeline.ts`, gateway execute/stream/pipeline route handlers; ADR-0030 resolved by ADR-0036; middleware auth/pipeline and gateway route tests | Auth middleware resolves identity; it does not enforce role/action/resource permissions. Implement default-deny authorization at every protected route and test forbidden actions/resources. |
| R-06 | Tenant/application isolation | IN_PROGRESS | 75% | 25% | `packages/middleware/src/tenant.ts`, `packages/gateway-runtime/src/http/routes/execute.ts`, `execute-stream.ts`, `execute-pipeline.ts`; middleware and route tests including credential isolation | Authenticated tenant binding rejects mismatched request assertions. Add first-class application scope and comprehensive cross-tenant negative tests for all routes, credentials, streams, pipeline and usage. |
| R-07 | Secret manager integrations | IN_PROGRESS | 50% | 25% | `packages/credential-resolver/src/sources/env-secret-source.ts`, `db-secret-source.ts`, `vault-transit.ts`, `envelope-encryption.ts`, `types.ts`; Vault Transit tests; `docs/release/KNOWN_LIMITATIONS.md` §4.1 | Only environment and DB-source abstractions exist; DB source currently fronts in-memory storage. Implement and qualify a selected Vault/cloud KMS/secret-manager adapter; verify no plaintext leakage. |
| R-08 | Runtime configuration control | IN_PROGRESS | 65% | 25% | `packages/config/src/schema.ts`, `loader.ts`, `sources.ts`, `postgres-config-store.ts`; migration `packages/config/migrations/001_versioned_runtime_config.sql`; config loader/schema/source/PostgreSQL-store tests | Schema validation and source watching exist. Add explicit versioning, change audit, rollout/rollback controls and a production profile that rejects insecure/in-memory fallback. |
| R-09 | Canonical execution contract | IN_PROGRESS | 50% | 25% | `packages/core-contracts/src/request.ts`, `response.ts`, `errors.ts`, `streaming.ts`; core-contracts acceptance/request/response/streaming tests | Typed request/response/error contracts exist, but frozen v1 has no explicit model/provider constraint or principal/application identity field. Ratify backward-compatible v2 extension and precedence. |
| R-10 | RuntimeOS client SDK | NOT_STARTED | 0% | 0% | No dedicated public typed client SDK package found in current repository tree; server-side contracts and adapters are not a client SDK | Build and publish a typed client with auth, deadlines, streaming, cancellation, error mapping, request IDs and telemetry; provide a sample integration. |
| R-11 | Ollama provider adapter | NOT_STARTED | 0% | 0% | Current provider packages found: `packages/providers/groq`, `packages/providers/nvidia-nim`; no Ollama adapter package | Implement Ollama against ProviderAdapter; include health, chat/generation, streaming, errors and conformance tests. |
| R-12 | Qwen model registration | NOT_STARTED | 0% | 0% | `packages/model-registry/src/seed-data.ts`; no Qwen registrations evidenced in current seed data | Register supported Qwen variants with provider/runtime, modality, context, limits, parameters and availability; test local runtime constraints. |
| R-13 | Explicit model selection | NOT_STARTED | 0% | 0% | `packages/core-contracts/src/request.ts` does not expose explicit model selection; `docs/adr/0032-provider-model-selection-constraints.md` is proposed | Add approved model/alias request semantics and enforce entitlement, availability, budget and policy before dispatch; retain automatic routing default. |
| R-14 | Automatic model selection | IN_PROGRESS | 75% | 25% | `packages/policy-engine/src/policy-engine.ts`, `candidate-query.ts`, `model-scorer.ts`, `routing-rules.ts`; policy-engine tests; orchestrator strategy integration tests | Task/capability filtering, scoring, ranking and fallback-plan assembly exist. Validate all inputs (health, cost, constraints) on current CI and demonstrate runtime routing/failover. |
| R-15 | Capability/model registry completeness | IN_PROGRESS | 50% | 25% | `packages/model-registry/src/model-descriptor.ts`, `seed-data.ts`; `packages/capability-registry/src`; model/capability registry tests | Registry describes context, structured output, tools, streaming and cost dimensions, but full modalities/embeddings/parameters and provider-specific completeness are not established. Complete schema and audit all models. |
| R-16 | Provider discovery and conformance | IN_PROGRESS | 50% | 25% | `packages/providers/provider-sdk/src/provider-adapter.ts`, `conformance.ts`; Groq and NIM adapter conformance tests | Shared conformance suite and two adapters exist. Expand failure/streaming/wire-edge coverage, live health discovery and run the suite successfully for every adapter on current main. |
| R-17 | Additional provider adapter path | IN_PROGRESS | 25% | 25% | `packages/providers/provider-sdk/README.md`, `provider-adapter.ts`; Groq/NIM adapter tests | Adapter authoring contract exists and two providers are implemented, but the acceptance criterion requires an additional independently implemented provider beyond the current shipped set. Add third adapter and prove conformance. |
| R-18 | Policy enforcement engine | IN_PROGRESS | 50% | 25% | `packages/policy-engine/src/policy-engine.ts`, `routing-rules.ts`; policy-engine tests | Execution-plan selection and routing policy exist; identity-based default-deny authorization at the execution boundary does not. Integrate authorization decision and explicit deny reasons before execution. |
| R-19 | Model access policy | NOT_STARTED | 0% | 0% | No tenant/application/role model allowlist enforcement found; ADR-0030/0032 are proposed | Implement model aliases and tenant/application/principal allowlists, including hard explicit-model checks and negative tests. |
| R-20 | Capability access policy | IN_PROGRESS | 25% | 25% | `packages/capability-registry/src/registry.ts`, `packages/strategy-layer/src/stages/capability-resolution-stage.ts`; capability and strategy tests | Capability discovery/resolution exists, but capability grants are not an authorization boundary. Add principal-scoped grants/denials and default-deny tests. |
| R-21 | Credential ownership/fallback policy | IN_PROGRESS | 25% | 25% | `packages/credential-resolver/src/resolution-chain.ts`, `scope-resolvers.ts`, `resolver.ts`; `docs/adr/0031-explicit-credential-ownership-and-fallback-policy.md`; resolver/scope tests | Ordered scope resolution and tenant checks exist; BYOK-required versus platform-spend permission and full owner attribution are not enforced. Resolve ADR and implement policy/audit. |
| R-22 | Budget enforcement configuration | IN_PROGRESS | 50% | 25% | `packages/budget-governance/src/budget-enforcer.ts`, `packages/gateway-runtime/src/bootstrap.ts`; budget/bootstrap tests; ADR-0035 | Shadow/enforcing modes and durable-ledger injection guard exist, but bootstrap defaults to in-memory ledger. Expose safe production configuration and prove fail-closed startup with no durable ledger. |
| R-23 | Budget action routing | IN_PROGRESS | 50% | 25% | `packages/budget-governance/src/budget-enforcer.ts`, `budget-routing-rule.ts`, `packages/strategy-layer/src/stages/budget-enforcement-stage.ts`; budget-routing/strategy tests | Alert/block/downgrade mechanisms exist; provider exclusion rule is not connected to live PolicyContext. Wire provider-switch/exclusion action end-to-end and test actual dispatch change. |
| R-24 | Persistent usage accounting | IN_PROGRESS | 25% | 25% | `packages/budget-governance/src/budget-ledger.ts`, `types.ts`; budget-ledger/enforcer tests | Spend accounting exists only in an in-memory, process-local ledger. Implement durable, idempotent records keyed by tenant/application/model/provider/request and reconciliation. |
| R-25 | Usage/reporting APIs | NOT_STARTED | 0% | 0% | `docs/release/KNOWN_LIMITATIONS.md` §2.1 records `GET /v1/usage` as not implemented; no usage route in gateway-runtime tree | Implement authenticated, authorized, tenant-isolated, paginated usage/reporting APIs with filtering and contract tests. |
| R-26 | Provider cancellation | IN_PROGRESS | 25% | 25% | `packages/streaming/src/stream-manager.ts`, `packages/providers/provider-sdk/src/provider-adapter.ts`; stream cancellation tests; ADR-0004 | Cancellation stops downstream chunk delivery but ProviderAdapter has no AbortSignal; upstream provider work may continue. Extend adapter contract and prove network-level abort for supporting providers. |
| R-27 | Execution lifecycle | IN_PROGRESS | 25% | 25% | `packages/gateway-runtime/src/dispatch.ts`, `packages/orchestrator/src/orchestrator.ts`, telemetry/request IDs; gateway/orchestrator tests | Request-level correlation and terminal responses exist, but no durable lifecycle state machine, idempotent state transitions or recovery contract. Define and persist bounded lifecycle states. |
| R-28 | Retry and recovery | IN_PROGRESS | 75% | 25% | `packages/reliability/src/retry-engine.ts`, `backoff-policies.ts`, `timeout-manager.ts`; retry property/unit tests and orchestrator tests | Retry classification, backoff, timeout and fallback planning are implemented. Validate transient/permanent faults, deadline budgets and recovery behavior on current CI and integration runtime. |
| R-29 | Distributed resilience | IN_PROGRESS | 25% | 25% | `packages/reliability/src/circuit-breaker.ts`, `health-monitor.ts`; circuit-breaker/health tests; KNOWN_LIMITATIONS §1.1 | Circuit breaker and health monitor are in-memory. Implement shared state backend and prove cross-instance breaker/health convergence and rate-limit consistency. |
| R-30 | Streaming failure semantics | IN_PROGRESS | 50% | 25% | `packages/streaming/src/stream-manager.ts`, `packages/gateway-runtime/src/http/routes/execute-stream.ts`, orchestrator stream path; streaming and cancellation tests; KNOWN_LIMITATIONS §5.2 | SSE and terminal post-first-chunk error semantics exist; pre-first-chunk failover and disconnect/abort behavior require explicit end-to-end proof. Add deterministic failure matrix tests. |
| R-31 | Execution audit trail | IN_PROGRESS | 50% | 25% | `packages/credential-resolver/src/audit.ts`, `packages/telemetry/src/logger.ts`, `tracer.ts`; audit/telemetry tests | Credential audit and request telemetry exist, but complete caller→policy→model/provider→credential reference→usage→outcome trace linkage is not established. Add end-to-end correlation and secret-redaction tests. |
| R-32 | OpenTelemetry exporters | IN_PROGRESS | 25% | 0% | `packages/telemetry/src/telemetry.ts`, `tracer.ts`, `metrics.ts`; telemetry unit tests | Telemetry abstractions/in-memory or logging implementations exist; no production OTLP exporters/configuration/sampling evidence. Add exporter wiring and collector integration test. |
| R-33 | Operational API and OpenAPI | IN_PROGRESS | 25% | 25% | `packages/gateway-runtime/src/http/routes/health.ts`, `router.ts`; health/router tests; `docs/adr/0027-api-contract-publication.md` proposed | Health route exists; OpenAPI and required usage/operational endpoints are incomplete. Publish versioned OpenAPI and test readiness semantics plus auth scopes. |
| R-34 | Deployment acceptance | IN_PROGRESS | 50% | 25% | `apps/gateway-server/src/http/server.ts`, `server-config.ts`, `lifecycle.ts`; deployment docs and gateway lifecycle/config tests | Deployable server and deployment instructions exist. TLS is external; production durable stores/KMS, secret injection, rollback and production smoke evidence remain to be demonstrated. |
| R-35 | Multi-step orchestration | IN_PROGRESS | 75% | 25% | `packages/pipeline-orchestrator/src/pipeline-orchestrator.ts`, `packages/gateway-runtime/src/http/routes/execute-pipeline.ts`; pipeline and route tests | Sequential pipeline is wired through RuntimeOS execution. Conditional branching and per-step policy/budget enforcement need acceptance-level proof and gap closure. |
| R-36 | Agent execution primitives | IN_PROGRESS | 50% | 25% | `packages/agent-registry/src/agent-contract.ts`, `agent-registry.ts`; `packages/agent-orchestration/src/plan-contract.ts`, `plan-validation.ts`, `dag-scheduler.ts`; agent registry/plan tests | Agent manifests, registry, DAG contracts, validation and scheduling primitives exist. No complete bounded runtime executor, durable task lifecycle or full trace/policy/budget propagation is evidenced. |
| R-37 | Governed tool invocation | IN_PROGRESS | 25% | 25% | `packages/core-contracts/src/response.ts` ToolCall shape; `packages/plugin-system/src/plugin-contract.ts`, plugin-host; plugin tests | Tool-call data shape and plugin hooks exist, but no governed tool registry/authorization/argument validation/invocation runtime is wired end-to-end. Implement policy-gated tool execution. |
| R-38 | Execution checkpoints/recovery | NOT_STARTED | 0% | 0% | No checkpoint/resume store or runtime implementation found in current tree | Define checkpoint schema and idempotency semantics; implement durable checkpoint/resume with tenant isolation and recovery tests. |
| R-39 | Plugin-system integration | IN_PROGRESS | 50% | 25% | `packages/plugin-system/src/plugin-host.ts`, `loader.ts`, `discovery.ts`; plugin lifecycle/execution tests | Plugin host, registration and hooks exist, but plugin host is explicitly not wired into orchestrator/runtime composition. Integrate with permissions, isolation, telemetry and conformance tests. |
| R-40 | Meeting Intelligence integration | NOT_STARTED | 0% | 0% | No MI client integration or end-to-end evidence in RuntimeOS repository; separate MI repository/runtime not audited as part of this source pass | Audit MI repository and production configuration; migrate Meeting QA to RuntimeOS contract/SDK, mediate Ollama/Qwen through RuntimeOS and pass MI regression/E2E tests. |
| R-41 | Application integration reference | NOT_STARTED | 0% | 0% | No second independent application client or two-client acceptance evidence located in RuntimeOS repository | Build a small second reference client; prove MI and reference client use the same authenticated contract, policy, routing and telemetry path. |

### 9.3 Register interpretation and dependencies

1. **No item is marked VERIFIED.** The latest current-main CI run failed and its logs were unavailable; production acceptance evidence is also absent for the infrastructure/security items.
2. **Implementation foundations are real:** tenant binding (R-06), automatic routing (R-14), retry mechanics (R-28), sequential orchestration (R-35), and agent registry/DAG planning (R-36) have substantive code. Their percentages remain below 100% because acceptance criteria extend beyond the present code.
3. **Critical blockers/dependencies:** R-01/R-02/R-03 require production persistence/shared state; R-04/R-05 are prerequisites for R-19/R-20/R-25/R-37; R-07 is required for production secret safety; R-09/R-10 precede clean app integration; R-11/R-12 precede Ollama/Qwen acceptance; R-22/R-24 precede safe enforcing budgets; R-26 is needed for true provider cancellation; R-36/R-37/R-38/R-39 are prerequisites for a complete governed agent runtime; R-40/R-41 require client-side integration evidence.
4. **Architecture decisions:** R-00B remains open. ADR-0029 through ADR-0032 are proposed, not accepted. Do not implement conflicting identity, authorization, credential fallback or explicit-selection semantics until the decisions are resolved or the user explicitly directs an implementation path.
5. **R-00A is outside the 42-ID count.** PR #6 was merged; PR #5 and #7 were closed with selected changes ported; the nine stale branches were deleted. This cleanup is recorded in the progress log above.
6. **Scoring:** Do not calculate a new overall maturity percentage from these row scores yet. First agree fixed workstream weights and resolve whether blocked/externally dependent acceptance criteria are scored as zero, excluded with risk acceptance, or separately reported. The historical 60% remains an estimate.

### 9.4 Next execution sequence

- **First:** restore trustworthy CI evidence for exact main SHA; inspect the failed run or trigger a fresh run only after the failure cause and workflow behavior are understood.
- **Second:** close R-00B architecture decisions (principal model, authorization matrix, credential ownership/fallback, explicit provider/model selection).
- **Third:** execute R-01 through R-08 in dependency order, beginning with production persistence and shared state, then principal/RBAC and secret-manager integration. Do not enable production budget enforcement before R-24 is durable.
- **Fourth:** deliver R-09 through R-17, including SDK, Ollama/Qwen, explicit model selection and provider conformance.
- **Fifth:** wire governance and usage (R-18 through R-25), then reliability/operations (R-26 through R-34).
- **Sixth:** finish governed agent execution and client acceptance (R-35 through R-41), with MI and a second application proven against the same contract.


### 9.5 Architecture decision resolution — 2026-12-30

**R-00B decision work:** Architecture decisions are recorded in accepted [ADR-0036](../adr/0036-runtimeos-durable-foundations-identity-and-governance.md), committed as `8c5d032ff2dfd8b007536c123d3d2656732cf890`. ADR-0029, ADR-0030, ADR-0031 and ADR-0032 were updated to Accepted with ADR-0036 as their binding resolution. The ADR index was updated.

Binding choices:
- PostgreSQL is the durable system of record for model registry, credentials, principal/key/grant data and versioned configuration.
- Redis is the shared ephemeral state backend for rate limits, cache, circuit breaker and provider health.
- HashiCorp Vault Transit is the reference production key-management integration; core interfaces remain vendor-neutral.
- Stable user/application principals are separate from gateway API-key credentials; API keys are stored as keyed verifiers, not plaintext.
- Default-deny action/resource authorization is required; human roles and application workload grants are distinct. Delegated human execution is deferred until a trusted token-exchange design exists.
- New production tenants default to BYOK-required; platform spend requires explicit organization policy and approval. Invalid credentials fail closed.
- Automatic task/capability routing remains the default. Future hard pins require providerId + modelId and cannot fall back outside the pin.
- Runtime configuration is versioned/audited, with validate → persist → activate → observe → rollback semantics. Production rejects in-memory stores, generated encryption keys and insecure defaults.

**Implementation boundary:** These decisions resolve the architecture questions; they do not close R-01–R-08. The source code still needs PostgreSQL/Redis/Vault adapters, migrations, production composition-root wiring, default-deny route enforcement and restart/multi-instance/runtime tests. No production data or deployment was changed.

| Date | Item(s) | Change | Branch / commit | Evidence | Updated by |
|---|---|---|---|---|---|
| 2026-12-30 | R-00B | Accepted durable infrastructure, principal/RBAC, credential ownership, secret management, runtime config and explicit selection decisions. | main / ADR-0036 `8c5d032ff2dfd8b007536c123d3d2656732cf890`; ADR updates through `8df40e210e57dde9803ddb44400a56506eb98d58` | ADR-0036 committed; ADR-0029–0032 marked accepted/resolved; ADR index updated. Implementation remains pending and separately scored. | ChatGPT |


### 9.6 R-01/R-02 implementation increment — 2026-12-30

- R-01 added `PostgresModelStore` with parameterized queries, JSONB descriptor validation, composite provider/model identity and revision-incrementing upsert. Added migration `packages/model-registry/migrations/001_model_registry.sql`, unit-test source `packages/model-registry/test/postgres-model-store.test.ts`, and package export. Source commits: `9b5646d`, `2f671ed`, `9cb51ac`, `2b2cd37`.
- R-02 added `PostgresCredentialStore` with encrypted-ciphertext persistence, tenant-scoped lookup, compare-and-swap rotation and migration `packages/credential-resolver/migrations/001_credentials.sql`. Added unit-test source and export. Source commits include `492c9ff`, `976ffa5`, `3d55dc3`, `816df19`, `dd47085`, `7cb9234`, `b791507`.
- Both adapters accept a host-supplied PostgreSQL executor; this avoids coupling domain packages to a specific driver. No driver or live database has yet been provisioned/wired by the application composition root. Migrations have not been run against PostgreSQL.
- R-01 implementation estimate moved 25% → 50%; R-02 moved 50% → 65%. Validation remains 25% (test source present; no successful CI or live database run). Neither item is complete.
- CI run `52805099570` on `b791507d5f254023173830ffb8b124d278c94d50` failed before executing any steps: GitHub job metadata reports `runner_id=0`, empty runner name and an empty step list. This is runner assignment/infrastructure evidence, not a code-test failure. A retry was requested; its result is pending.
- R-03 through R-08 remain open and have not been represented as implemented by this increment.

| Date | Item(s) | Change | Branch / commit | Evidence | Updated by |
|---|---|---|---|---|---|
| 2026-12-30 | R-01, R-02 | Added PostgreSQL model and encrypted-credential storage adapter foundations, SQL migrations and unit-test source. | main / `b791507d5f254023173830ffb8b124d278c94d50` | Current-main files listed above; CI run 52805099570 failed at runner assignment before steps; rerun requested. | ChatGPT |


### 9.7 R-07/R-08 implementation increment — 2026-12-30

- R-07 added `VaultTransitKeyEncryptionProvider` implementing the existing provider-neutral `KeyEncryptionProvider` interface. It calls Vault Transit encrypt/decrypt, validates Vault ciphertext version metadata, enforces HTTPS unless local development explicitly opts into HTTP, bounds request timeout and avoids including the Vault token in error messages. Added unit-test source and package export. Commits: `5d33383`, `76941e7`, `9422b27`.
- R-08 added `PostgresVersionedConfigStore`: immutable config versions, actor/change-summary metadata, atomic active-version pointer, rollback by re-activating a prior version, and polling-based ConfigSource watch. Added migration and unit-test source. Commits: `d06bbe7`, `fff715e`, `9d92c0e`, `e9fe655`, `ee24ee6`, `440f8d5`, `056dcaa`.
- R-07 implementation estimate moved 25% → 50%; R-08 moved 50% → 65%. Validation remains 25% (test source present; no successful CI or live Vault/PostgreSQL execution evidence).
- The Vault adapter is not yet wired into the gateway composition root; production startup does not yet require Vault. The config store is not yet selected by the gateway server's startup loader. Both items remain IN_PROGRESS.
- R-03 (Redis shared state), R-04 (durable principal lifecycle), R-05 (route-level default-deny authorization) and R-06 (full cross-route application isolation) remain open. R-01/R-02 still require app wiring, migration runner and live database tests.
- CI on this sequence continues to show runner assignment failures. Latest observed runs for this increment were queued/in progress at time of recording; no green current-main result is claimed.

| Date | Item(s) | Change | Branch / commit | Evidence | Updated by |
|---|---|---|---|---|---|
| 2026-12-30 | R-07, R-08 | Added Vault Transit key provider and versioned PostgreSQL configuration store, migrations and test source. | main / `056dcaa8b6348659cd09d244bb3cbc6664930dad` | Source and migration files present; CI execution not yet established; no live Vault/DB validation. | ChatGPT |


### 9.8 R-04/R-05 identity and authorization increment — 2026-12-30

- R-04 added `PostgresIdentityStore` and `packages/middleware/migrations/001_principals_and_gateway_keys.sql`. It models user/application principals, scoped role/permission grants, audience-bound gateway credentials, HMAC-SHA-256 key verifiers using a deployment-supplied pepper, one-time API-key issuance, expiry/revocation, principal disablement and last-used tracking. Raw gateway keys are returned only at issuance and are not persisted. Unit-test source added. Commits: `d025b50`, `dac2511`, `e1480ef`, `fccd370`, `6bda429`, `e4937f1`.
- R-04 remains partial: this store is not wired into `AuthMiddleware` or the gateway composition root; legacy `GATEWAY_API_KEYS_JSON` authentication remains the active path. No migration has been applied to a database, no provisioning/rotation admin workflow exists, and the store has not been live-tested.
- R-05 added default-deny `AuthMiddleware.authorize` for the currently exposed `inference.execute` action. It checks authenticated organization/workspace/project/user scope and explicit role rules. Non-streaming, streaming and pipeline execution routes now invoke authorization before downstream execution. Added tests for allowed workspace execution, unknown-action denial and denial without a workspace/project grant. Commits: `9d9936d`, `b4025f0`, `0a56ac5`, `c5fa670`, `bd0cd1e`, `01fd79d`, `8945cce`.
- R-05 remains partial: only the existing inference action is wired; administrative resources/actions, application-principal permission evaluation, durable grant lookup, grant expiry/revocation propagation and full resource ancestry tests remain. The legacy API-key path still maps directly to tenant/role.
- R-04 implementation estimate moved 25% → 50%; R-05 moved 25% → 50%. Validation remains 25% because test source exists but CI has not executed.
- Current GitHub Actions runs continue to be assigned no runner (`runner_id=0`, empty runner name, no steps). Latest run `52805749315` for commit `8945cce47c810cc633bf12dae92e1ffda472b024` was queued with no runner assigned at the time checked. This prevents CI validation; it is not evidence of a code-level test failure.

| Date | Item(s) | Change | Branch / commit | Evidence | Updated by |
|---|---|---|---|---|---|
| 2026-12-30 | R-04, R-05 | Added durable principal/key/grant store foundation and default-deny authorization on all currently exposed inference routes. | main / `8945cce47c810cc633bf12dae92e1ffda472b024` | New source, migrations and test files; CI runner assignment unresolved; no live PostgreSQL or cross-instance test. | ChatGPT |


**Latest audit head:** `b1336f9cd6aa30a82602a15b6cc247ed2bb13511`. Latest CI run `52805785356` has not executed a step; its job is queued with `runner_id=0`, empty runner name and no steps. No green validation is claimed.
