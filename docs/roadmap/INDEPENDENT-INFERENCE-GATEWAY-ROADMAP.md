# RuntimeOS — Independent Inference Gateway Roadmap

**Document status:** Proposed execution roadmap  
**Roadmap owner:** RuntimeOS engineering  
**Baseline:** v1.2 codebase on `main`, commit `7983c94fe4f78b687671b28be25bbd880d278aa4`  
**Last assessed:** 2026-12-13  
**Companion assessment:** [Independent Gateway Gap Assessment](../release/INDEPENDENT-GATEWAY-GAP-ASSESSMENT.md)  
**Architecture authority:** [Architecture Specification](../architecture/architecture-spec.md) and [Engineering Implementation Blueprint](../architecture/engineering-blueprint.md)

---

## 1. Purpose

This roadmap defines the next evolution of RuntimeOS from the existing v1.2 AI Gateway implementation into an independently deployable, secure, multi-tenant inference gateway.

RuntimeOS must be usable by Meeting Intelligence and by unrelated applications without depending on any consumer application's business logic, data model, worker implementation, or release cycle.

The roadmap is additive to the existing platform. It does not replace the approved Architecture Specification or the Engineering Blueprint's EM-0 through EM-11 implementation history. Those documents remain authoritative for the architecture and the original build sequence. This roadmap addresses the productionisation and capability gaps that remain after that implementation sequence.

## 2. Product charter

### Mission

Provide a provider-independent execution layer through which applications can invoke cloud and local inference capabilities using one stable contract, with consistent identity, credential ownership, routing, governance, usage accounting, reliability and observability.

### RuntimeOS owns

- A stable public inference API and supported client contracts.
- Provider and model abstraction, capability discovery and provider conformance.
- Tenant, application and service identity; authentication and authorization.
- Bring-your-own-key (BYOK) credential resolution and lifecycle management.
- Model selection, policy enforcement, routing and bounded inference execution.
- Streaming, cancellation, retries, failover and execution reliability.
- Usage, cost attribution, quotas and budget enforcement.
- Platform telemetry, audit records, operational health and deployment interfaces.

### Consumer applications own

- Business workflows, domain-specific agents and task decomposition.
- Application data, user experience, domain prompts and product-specific policies.
- Durable business-process state, approval flows and application-level job orchestration.
- Their own application identity and the decision about which RuntimeOS capabilities to invoke.

RuntimeOS may execute a bounded inference request or an explicitly supported inference pipeline. It must not become the durable workflow engine for its consumers.

## 3. Design principles

1. **Independent by construction.** RuntimeOS must not import, call or require Meeting Intelligence or any other consumer application.
2. **Provider-neutral core.** Provider-specific protocols, SDKs, request shaping and response translation stay inside provider adapters.
3. **One canonical execution contract.** Task-oriented routing and explicit model selection are supported as distinct caller intents, not as provider-specific API branches.
4. **Credential ownership is explicit.** A request must not silently move from caller-owned BYOK credentials to platform-paid credentials when policy or availability changes.
5. **Security before scale.** Durable tenant isolation, key management and authorization precede opening management APIs to external tenants.
6. **Durable state where correctness requires it.** Credentials, identity, policy, usage and budgets cannot depend on process memory in production.
7. **Stateless compute, shared services.** Gateway instances should be replaceable and horizontally scalable; shared state belongs in durable/shared infrastructure.
8. **Interface-first evolution.** Extend existing package seams and preserve in-memory adapters for deterministic tests. Avoid a rewrite of the orchestrator or Strategy Layer.
9. **Evidence-based completion.** A milestone is complete only when its acceptance criteria, tests and operational evidence exist.
10. **Cost-conscious delivery.** Prefer existing infrastructure, local development and free quotas for engineering validation. Production security and durability must not be weakened to preserve a zero-cost prototype.

## 4. Baseline and target state

The repository already contains a substantial platform foundation. The roadmap is therefore focused on closing production gaps rather than rebuilding existing components.

| Capability           | Baseline at v1.2                                                                 | Target state                                                                                            |
| -------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Execution core       | Shared gateway runtime, orchestrator, REST and SSE entrypoints                   | Stable, versioned, documented and independently consumed API                                            |
| Provider abstraction | Provider SDK and conformance harness; Groq and NVIDIA NIM adapters               | Cloud and local inference adapters conforming to the same contract                                      |
| Model registry       | Descriptor/query abstraction with in-memory store                                | Durable catalog, capability metadata and controlled refresh                                             |
| Credentials          | Scoped resolver, encryption abstraction and internal credential-store operations | Durable BYOK management, stable key management, validation and rotation lifecycle                       |
| Identity             | API-key authentication and tenant context                                        | Tenant/application/service identities, managed keys and enforced RBAC                                   |
| Routing              | Policy Engine and optional Strategy Layer                                        | Hard eligibility constraints followed by explainable quality/latency/cost optimization                  |
| Reliability          | Retry, timeout, circuit-breaker, health and SSE foundations                      | End-to-end cancellation and shared multi-instance operational state                                     |
| Usage and budgets    | Usage/cost foundations and budget enforcement logic                              | Durable, concurrency-safe attribution and enforceable budgets for streaming and non-streaming execution |
| Observability        | Structured logs and telemetry abstractions                                       | Exported traces/metrics, durable audit trail and operational SLOs                                       |
| Deployment           | Node/container and Vercel composition roots                                      | Repeatable independent deployments with production-safe shared services                                 |

### Baseline limitations to retain as explicit work

- The default composition root constructs in-memory credential storage and a process-generated encryption key. This is not a durable production key-management arrangement.
- Model registry and budget ledger implementations are in-memory; budget spend is not durable across restarts or instances.
- The gateway's documented public credential, task-catalog and usage routes are not fully implemented.
- Authentication resolves identity context, but role-based authorization is not enforced across management actions.
- Gateway API keys are configured at startup rather than managed through a complete runtime lifecycle.
- BYOK resolver/storage foundations exist, but registration does not perform provider live-validation and the public management surface is absent.
- Rate limiting, response cache, circuit-breaker state and provider-health state are process-local.
- Provider timeout/cancellation does not yet abort underlying provider work end-to-end.
- Budget provider exclusion is calculated but is not yet applied to live routing.
- Telemetry exporters are not registered by default; deployment wiring is required.
- Real provider adapters currently include Groq and NVIDIA NIM; frontier and local inference adapter coverage remains to be added.

These are baseline findings, not claims that the existing packages are unimplemented. See the companion Gap Assessment and Known Limitations for source-level detail.

## 5. Target architecture

The intended request path is:

1. A consumer application authenticates to RuntimeOS using its application/service identity.
2. RuntimeOS validates tenant scope, authorization, request contract and caller constraints.
3. The Strategy Layer and Policy Engine resolve capabilities, model eligibility, credential ownership and routing policy.
4. The Credential Resolver obtains the correct platform or BYOK credential without exposing secret material to the consumer.
5. The Orchestrator executes through a provider adapter, applying retry, timeout, cancellation and streaming semantics.
6. Usage and cost are normalized and attributed to the tenant, application, credential owner, provider and model.
7. The response and execution metadata are returned through the canonical API; telemetry and audit events are emitted independently.

### Logical component boundaries

| Layer                       | Responsibility                                                    | Existing implementation to evolve                      |
| --------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------ |
| API and identity            | Versioned contract, authentication, tenant scope, RBAC            | `core-contracts`, `middleware`, gateway runtime        |
| Policy and strategy         | Capability resolution, model eligibility, route decision          | `policy-engine`, `strategy-layer`, registries          |
| Execution                   | Bounded inference execution and pipeline entrypoint               | `orchestrator`, `pipeline-orchestrator`                |
| Provider adapters           | Translate canonical requests to provider protocols                | `provider-sdk`, `packages/providers/*`                 |
| Credentials                 | Resolve and protect provider secrets                              | `credential-resolver`                                  |
| Durable control plane       | Identity, credentials, model catalog, policies, budgets and usage | New implementations behind existing storage interfaces |
| Shared operational services | Rate limits, cache coordination, health and circuit-breaker state | Existing middleware and reliability interfaces         |
| Observability               | Traces, metrics, structured logs and audit                        | `telemetry` and deployment composition                 |
| Hosting                     | Container and serverless request lifecycle                        | `gateway-server`, `vercel-adapter`                     |

## 6. Roadmap phases

The phases are dependency ordered. They are outcome-based rather than calendar commitments; effort and sequencing can be refined after each phase's discovery and test results.

### Phase 0 — Contract, architecture and security baseline

**Status:** Partially complete. ADR-0028 authenticated tenant binding is accepted, implemented across non-streaming, streaming and pipeline execution, and covered by tests. Principal/service identity, default-deny RBAC, credential ownership policy and provider/model hard constraints remain proposed in ADR-0029 through ADR-0032.

**Objective:** Freeze the external behavior and security boundaries before introducing persistent services or more providers.

**Work**

- Audit every public request, response, error, streaming and pipeline contract against the actual Zod schemas and route handlers.
- Decide how to support task-based routing and explicit provider/model pinning without breaking existing v1 clients. Use an additive v1 extension only if compatibility can be proven; otherwise define a versioned v2 contract.
- Define canonical tenant, organization, workspace, project, user, application and service identity semantics. The authenticated tenant binding portion is implemented by ADR-0028; application/service principal and authorization semantics remain open.
- Define credential ownership, precedence and fallback behavior. A caller-mandated BYOK request must never silently incur platform spend. ADR-0031 records a proposed policy; it is not yet accepted.
- Define the minimum normalized execution metadata: selected provider/model, credential owner, route reason, usage, cost-estimation status, latency, request correlation and terminal outcome.
- Review open ADRs that affect cancellation, configuration, policy, middleware, Runtime Profiles and budget provider exclusion. Record decisions before implementation.
- Produce a threat model and data classification for credentials, prompts, outputs, tenant identifiers, usage and audit records.

**Deliverables**

- Contract compatibility matrix and API evolution decision.
- Identity and authorization model.
- Credential precedence policy.
- ADR decisions or explicit deferred decisions with owners.
- Threat model and security test plan.

**Current evidence**

- ADR-0028 closes the P0 body-tenant spoofing gap: authenticated identity supplies effective tenant scope; mismatches are rejected with 403; omitted child scope inherits authenticated scope. Non-streaming, streaming and pipeline paths are covered by tests.
- ADR-0029 through ADR-0032 are proposed design decisions and must not be treated as accepted implementation authority.

**Exit criteria**

- Existing v1 behavior has regression tests.
- No ambiguous tenant or credential ownership semantics remain for the first production release.
- Interface changes have approved ADRs and migration plans.

### Phase 1 — Durable persistence and key management

**Status:** Design baseline documented. The provider-neutral envelope-encryption primitive, async-compatible credential encryption path, bootstrap injection seam, and compare-and-swap credential envelope rotation are implemented on the draft branch with integration tests. Durable database/KMS adapters, migrations, explicit production-profile enforcement and operational verification remain outstanding. No database or KMS target has been selected or provisioned. See [Phase 1 Durable State Design](../phase1/PHASE-1-DURABLE-STATE-DESIGN.md).

**Objective:** Remove production dependence on process-local storage for security-sensitive and financially significant state.

**Work**

- Implement durable PostgreSQL adapters behind the existing storage interfaces for credentials, model registry, configuration/policies and budget ledger.
- Define schema migrations, indexes, tenant-scoped uniqueness, transaction boundaries and backup/restore procedures.
- Implement a provider-neutral envelope-encryption boundary for provider credentials. The primitive now uses a fresh DEK per secret, AES-256-GCM, versioned KEK metadata and DEK rewrapping; compare-and-swap rotation prevents stale writes. A production KMS adapter and stable key lifecycle remain outstanding.
- Keep local/test encryption adapters, and add production startup validation that rejects ephemeral or unsafe credential encryption configuration. The shared bootstrap now accepts injected credential-store and encryptor adapters; fail-closed production-profile enforcement remains outstanding.
- Introduce a Redis-compatible shared-state adapter for distributed rate-limit counters, cache coordination and shared health/circuit-breaker state where required.
- Define retention and deletion policies for credentials, usage, audit events and execution metadata.
- Add migration and recovery tests, including restart and multi-instance scenarios.

**Deliverables**

- Provider-neutral durable-state design baseline — documented; implementation pending.
- PostgreSQL implementations and migrations.
- Provider-neutral envelope-encryption primitive and async credential integration — implemented on the draft branch; production KMS adapter and deployment integration remain outstanding.
- Shared operational-state adapter.
- Production configuration and fail-closed startup validation.
- Backup, restore and key-rotation runbooks.

**Exit criteria**

- Credentials remain decryptable across restarts and deployment replacement.
- No production credential is encrypted using an unpersisted process-generated key.
- Budget and usage records survive restarts and concurrent writes.
- Two or more gateway instances observe shared rate-limit and health state correctly.
- Tenant-isolation and restore tests pass.

**Infrastructure guidance:** Evaluate the existing Supabase/PostgreSQL environment before introducing another database service, but do not reuse an unrelated project without explicit authorization. Keep the storage interfaces portable. Redis and KMS implementations must remain replaceable.

### Phase 2 — Tenant identity, authorization and BYOK management

**Objective:** Make RuntimeOS safe for independent application and enterprise tenants.

**Work**

- Introduce persistent application/service credentials with hashed-at-rest tokens, rotation, revocation, expiry and scoped permissions.
- Enforce RBAC and resource-level tenant authorization on every management and execution route.
- Define administrative roles and permission boundaries for organization, workspace, project and application scopes.
- Expose authenticated credential management endpoints for provider credential registration, listing metadata, validation, rotation, revocation and status.
- Validate provider credentials through a higher-level service using provider adapter health/validation capabilities; keep provider SDK dependencies out of the credential-resolver package.
- Ensure secret values are never returned after registration and never appear in logs, traces, errors or audit payloads.
- Record credential owner, provider, scope, status, last validation and rotation metadata without recording secret material.
- Implement explicit credential-resolution precedence and failure behavior, including no silent switch from BYOK to platform billing.
- Add negative authorization tests for cross-tenant access, privilege escalation and credential substitution.

**Deliverables**

- Tenant and service identity implementation.
- RBAC policy enforcement.
- Gateway client-key lifecycle.
- BYOK management API and validation service.
- Durable credential audit trail.

**Exit criteria**

- Every route has explicit authentication and authorization tests.
- Cross-tenant access is denied by default.
- BYOK can be registered, validated, rotated and revoked without exposing plaintext.
- Invalid or unavailable BYOK credentials fail according to caller policy; no unapproved billing fallback occurs.

### Phase 3 — Execution reliability and multi-instance operations

**Objective:** Make inference execution bounded, cancellable and predictable under concurrency and provider failure.

**Work**

- Add an end-to-end cancellation contract using `AbortSignal` or an equivalent provider-neutral primitive across HTTP/SSE, orchestrator, retry engine and provider adapters.
- Ensure client disconnects, deadlines and explicit cancellation abort underlying provider network work where supported.
- Complete shared rate limiting, cache coordination, circuit-breaker and health state using the shared operational backend.
- Define retry safety and idempotency behavior; do not retry non-idempotent operations without explicit policy.
- Make provider failover decisions observable and explainable; preserve the existing rule that a stream cannot silently switch providers after chunks have been emitted.
- Validate Vercel invocation duration, streaming lifecycle and cancellation separately from the long-running container deployment.
- Add load, soak, fault-injection and multi-instance tests.
- Register OpenTelemetry SDK/exporters through deployment configuration and define baseline service-level indicators.

**Deliverables**

- End-to-end cancellation support.
- Shared reliability adapters.
- Retry/idempotency policy and runbooks.
- Load and chaos test suites.
- Exported telemetry and operational dashboards.

**Exit criteria**

- Cancellation terminates provider work or reports a documented provider limitation.
- Multi-instance rate limits and provider health decisions are consistent.
- Fault injection demonstrates bounded retries and correct failover.
- Latency, timeout, error and availability measurements are available for a representative deployment.

### Phase 4 — Provider and local inference ecosystem

**Objective:** Expand provider choice without changing the canonical execution core.

**Initial adapters**

- OpenAI.
- Anthropic Claude.
- Google Gemini.
- Local inference endpoints, beginning with Ollama and compatible local OpenAI-style endpoints.

**Subsequent adapters, based on demand**

- Azure OpenAI.
- AWS Bedrock.
- Additional OpenAI-compatible hosted endpoints.
- Other provider-specific APIs when a concrete consumer or operational need exists.

**Work**

- Build each adapter as an isolated package implementing the existing ProviderAdapter contract.
- Extend conformance tests for tool use, structured output, multimodal inputs, streaming, usage reporting, rate limits, error translation, cancellation and provider-specific capability limits.
- Add real model identifiers and capability metadata to the model registry; remove placeholder identifiers from production configuration.
- Define provider/model availability refresh and deprecation handling.
- Add sandbox smoke tests using separately managed test credentials; keep ordinary CI deterministic and network-free.
- Verify local inference endpoint configuration, authentication, timeout, cancellation and health behavior. Local runtime access must be an explicit provider/deployment capability, not a consumer-specific worker dependency.

**Deliverables**

- Provider adapters and conformance reports.
- Production model catalog entries.
- Provider capability matrix.
- Local inference adapter and deployment guidance.
- Provider onboarding template and checklist.

**Exit criteria**

- Every released adapter passes the common conformance suite.
- Live sandbox tests pass for each enabled provider.
- Model capability metadata matches observed provider behavior.
- Provider failures are normalized without leaking provider-specific details into the core contract.

### Phase 5 — Intelligent routing, usage and economic governance

**Objective:** Make routing controllable, explainable and economically accountable.

**Work**

- Apply hard eligibility constraints before optimization: tenant allowlists, explicit model constraints, modality, context window, structured output/tool support, region/data residency, credential availability and provider health.
- Apply soft optimization only after hard constraints: quality, latency, cost, reliability and configured preferences.
- Support explicit model pinning and task/capability-driven routing as separate modes with clear precedence.
- Return a route-decision explanation suitable for debugging and audit, without exposing secrets or internal sensitive policy.
- Attribute usage to tenant, application, credential owner, provider, model and request.
- Distinguish provider-reported usage/cost from estimates; do not represent estimated cost as an invoice or provider bill.
- Normalize usage for streaming and non-streaming requests, including partial completion, cancellation, cache hits and provider errors.
- Make budget enforcement durable, transactionally safe and concurrency-aware.
- Close the existing provider-exclusion enforcement gap and expose budget policy through a supported, validated configuration surface.
- Add quota, alert, block and downgrade tests, including race conditions and boundary conditions.

**Deliverables**

- Explainable routing decision model.
- Usage and cost reporting API.
- Durable usage/budget ledger.
- Enforced budget actions and policy administration.
- Cost and reliability dashboards.

**Exit criteria**

- Hard constraints cannot be overridden by soft optimization.
- Usage attribution is complete for supported execution paths.
- Budget enforcement remains correct across restarts and concurrent instances.
- Provider exclusions affect actual candidate selection.
- Shadow-mode decisions are reviewed against real traffic before enforcement is enabled for a tenant.

### Phase 6 — Developer experience and independent deployment

**Objective:** Make RuntimeOS consumable without repository-specific knowledge or direct internal integration.

**Work**

- Generate and publish an OpenAPI specification from the canonical runtime schemas.
- Provide a supported TypeScript SDK and clear HTTP examples; add other SDKs only when there is a concrete adoption requirement.
- Document authentication, BYOK, routing modes, explicit model selection, streaming, cancellation, usage, errors, quotas and rate limits.
- Provide health/readiness endpoints and deployment-specific operational guidance.
- Keep the Node/container deployment as the reference for long-running and higher-concurrency workloads.
- Retain the Vercel adapter for compatible workloads, with documented function-duration and shared-state requirements.
- Add independent deployment automation, environment validation, secret wiring, migration steps, rollback and disaster-recovery procedures.
- Publish service SLOs and operational dashboards.
- Verify a clean external consumer can integrate using only the API specification and SDK, without importing RuntimeOS internal packages.

**Deliverables**

- OpenAPI and SDK.
- Integration examples and quickstart.
- Container and Vercel deployment guides.
- Operations, incident, backup and recovery runbooks.
- Independent consumer integration test.

**Exit criteria**

- A clean consumer project can authenticate, execute, stream, cancel and inspect usage using the public interface only.
- Container deployment passes production readiness checks.
- Vercel deployment passes its supported workload and cancellation checks.
- Rollback and recovery procedures are tested.

### Phase 7 — Production certification and controlled release

**Objective:** Release RuntimeOS as an independently operated inference service.

**Work**

- Complete threat-model remediation, dependency and secret scanning, penetration testing and tenant-isolation review.
- Run load, soak, fault-injection, recovery and provider sandbox tests against the release candidate.
- Validate operational alerts, dashboards, on-call ownership, SLOs and incident runbooks.
- Review data retention, deletion, privacy and audit controls.
- Verify cost ceilings and provider spend limits.
- Run the full release checklist and record evidence for every gate.
- Release progressively by environment/tenant; retain rollback capability.
- Obtain explicit production deployment approval before enabling production traffic.

**Exit criteria**

- All P0 security, durability and reliability gates are closed.
- No unresolved critical/high security findings.
- All supported provider adapters pass conformance and sandbox validation.
- Load and recovery targets are documented and met.
- Operations ownership and escalation are established.
- Release owner signs off on the evidence pack.

## 7. Milestone dependency map

| Phase                                               | Depends on                                           | Must not start before                                                    |
| --------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------ |
| Phase 0 — Contract and security baseline            | Existing v1.2 implementation and architecture        | Nothing; start first                                                     |
| Phase 1 — Durable persistence and key management    | Phase 0 identity, data and credential decisions      | Storage and key ownership decisions are approved                         |
| Phase 2 — Identity, authorization and BYOK          | Phase 0; Phase 1 persistence and KMS                 | Durable identity/credential storage is available                         |
| Phase 3 — Reliability and multi-instance operations | Phase 0; shared operational state from Phase 1       | Cancellation contract and shared-state interfaces are agreed             |
| Phase 4 — Provider ecosystem                        | Phase 0 contract; provider SDK and conformance suite | Canonical execution and capability contract is stable                    |
| Phase 5 — Routing and economics                     | Phases 1–4                                           | Identity, credential ownership, usage and provider metadata are reliable |
| Phase 6 — Developer experience and deployment       | Phases 0–5                                           | Public contracts and supported operational behavior are stable           |
| Phase 7 — Production certification                  | All previous phases                                  | All P0 exit criteria and release evidence are complete                   |

Provider adapter development can proceed in parallel with persistence after the public contract is frozen, provided it does not expose production tenant or credential management before Phases 1 and 2 are complete.

## 8. Release gates

A production release is blocked unless all of the following are true:

- [ ] Production uses durable storage for tenant identity, credentials, model configuration, usage and budget records.
- [ ] Credential encryption uses stable KMS-backed key management; no process-generated ephemeral production key.
- [ ] RBAC is enforced at every management and execution boundary.
- [ ] Cross-tenant isolation tests pass for all persistent resources.
- [ ] BYOK lifecycle is validated and secret material never appears in responses, logs, traces or audit events.
- [ ] Credential ownership and fallback behavior cannot create unexpected platform spend.
- [ ] Provider adapters pass common conformance and live sandbox tests.
- [ ] Routing enforces hard constraints before cost/latency/quality optimization.
- [ ] Cancellation reaches provider transports wherever supported and limitations are documented.
- [ ] Shared rate limits and reliability state work across multiple instances.
- [ ] Usage and cost are attributed; estimates are clearly distinguished from provider-reported usage.
- [ ] Budget ledger is durable and concurrency-safe; provider exclusion is enforced.
- [ ] OpenTelemetry exporters, audit persistence, dashboards and alerts are operational.
- [ ] OpenAPI, SDK, deployment and recovery documentation are current.
- [ ] Load, security, recovery and release-checklist evidence is recorded.
- [ ] Production deployment has explicit approval.

## 9. Delivery governance

### Definition of done

A roadmap item is complete only when:

- The implementation is merged through the repository's normal review process.
- Public interface changes have an ADR and compatibility tests.
- Unit, integration and relevant conformance tests pass.
- Security and tenant-isolation implications are tested.
- Documentation and deployment configuration are updated.
- Operational impact and rollback behavior are documented.
- The milestone's exit criteria have evidence, not just a code-complete status.

### Status vocabulary

- **Not started:** no implementation work has been accepted.
- **In progress:** implementation is underway; exit criteria are not yet met.
- **Implemented:** code exists, but validation or operational evidence is incomplete.
- **Verified:** all milestone-specific automated and integration checks pass.
- **Released:** verified and deployed through the approved release process.

### Cost discipline

- Prefer the existing repository, CI, Supabase/PostgreSQL and available free development quotas where suitable.
- Keep ordinary tests local and network-free; reserve paid provider calls for controlled sandbox validation.
- Do not introduce paid infrastructure without an explicit cost/benefit decision.
- Do not claim production-grade KMS, durability, isolation or availability using an insecure free-tier workaround. If a production dependency incurs cost, disclose it and obtain approval.

## 10. Explicit non-goals

This roadmap does not make RuntimeOS responsible for:

- Meeting Intelligence, meeting capture, meeting summaries or application-specific intelligence fields.
- Consumer-specific local agents, Windows worker polling, job claiming or application job queues.
- Domain-specific multi-agent workflows and business process orchestration.
- Consumer application databases, user interfaces or product release management.
- Training or hosting foundation models as a first-party model provider.

RuntimeOS may provide a provider-neutral interface to supported local inference endpoints. A consumer-owned worker or runtime bridge must remain a separately designed integration unless explicitly adopted as a platform capability through an ADR.

## 11. Relationship to existing repository plans

- The Architecture Specification remains the target architecture authority.
- The Engineering Implementation Blueprint remains the authoritative record of the EM-0 through EM-11 original build sequence.
- The Known Limitations document remains the source for the currently documented limitations.
- The Independent Gateway Gap Assessment provides the source-inspected baseline and prioritised gap matrix.
- This roadmap sequences the next productionisation work. It does not silently redefine existing architecture milestones or close draft ADRs.

## 12. First execution backlog

The first implementation cycle should produce the following artifacts before broad feature coding begins:

1. Contract inventory with compatibility classification for every public route and schema.
2. Tenant/application/service identity and RBAC matrix.
3. Credential ownership and precedence ADR, including no-fallback billing behavior.
4. Persistence adapter inventory mapping existing interfaces to PostgreSQL, shared operational state and KMS.
5. Data model and migration proposal for credentials, model catalog, policies, usage, budget ledger and audit.
6. Production bootstrap configuration that selects durable adapters and fails closed when required security services are absent.
7. Test plan covering restart durability, cross-tenant isolation, key rotation, concurrent budget writes and multi-instance behavior.

**The first release objective is not the largest provider count. It is a secure, durable and genuinely independent inference execution service that external applications can consume through a stable contract.**
