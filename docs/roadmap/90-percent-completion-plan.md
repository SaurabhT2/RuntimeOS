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
| R-00B | Reconcile architecture contract          | Record ADR for application-selected model vs RuntimeOS automatic model selection; define backward-compatible versioning and policy precedence.         | NOT_STARTED    |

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
- PR #5 (`feature/saurabh-ai-dynamic-orchestrator`) is closed without merging because it conflicts with current main. Its 32 changed paths were selectively ported to main, including the agent registry, orchestration planning contracts, tests and ADRs. The stale branch is retained only until the final branch cleanup.
- PR #7 (`feat/runtimeos-governance-hardening`) is closed without merging because it conflicts with current main. Its durable-ledger interface and fail-closed bootstrap guard, tests and ADR were selectively ported to main. A production durable ledger is not provisioned; the interface marker is not proof of durable storage. The stale branch is retained only until the final branch cleanup.
- PR #8 (roadmap), PR #5 and PR #7 are closed. No open PRs remain. The nine stale non-main branches can now be deleted; branch deletion is a user-run operation.
- PR descriptions and selective ports are not proof of end-to-end completion. Recheck current main, CI and runtime evidence before crediting any work.

## 7. Progress log

| Date       | Item(s)            | Change                                                                                                            | Branch / PR / commit                                              | Evidence                                                                                                                                                                                                                                | Updated by |
| ---------- | ------------------ | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| 2026-12-30 | Programme baseline | Created canonical 90% programme plan; all item-level completion statuses require evidence audit.                  | main                                                              | Canonical plan committed to main; no implementation claims.                                                                                                                                                                             | ChatGPT    |
| 2026-12-30 | R-00A              | PR #6 merged; useful PR #5 and #7 changes selectively ported to main; stale PRs #5 and #7 closed without merging. | main / PR #5, #6, #7 / `bf4359eeb9e60171369f9d41566b96128ded3a7f` | CI run #178 on parent commit `0f21f47` passed format, build, graph, lint, typecheck and tests. Runs #179 and #180 failed before runner assignment (zero steps); latest commit is awaiting CI verification. Vercel deployment is queued. | ChatGPT    |

## 8. Non-goals and architecture boundaries

- RuntimeOS is not the system of record for organizational knowledge or business context.
- RuntimeOS does not own domain-specific agent reasoning, business workflows or application UI.
- Applications do not embed provider credentials or provider-specific inference clients for governed inference.
- Model requests from applications are requests, not authorization grants; RuntimeOS policy remains authoritative.
- Do not enable production budget enforcement until a durable ledger is injected and tested.
