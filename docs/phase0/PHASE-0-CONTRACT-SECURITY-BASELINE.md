# Phase 0 — Contract, Architecture and Security Baseline

**Status:** Source audit complete; ADR-0028 tenant binding implemented and standard CI passed on source head `6754fba7cf79409f409b4fd96794a66fd5173fd1` (run #49197003644). Latest documentation head `650e5195212622fefb56f391e0849b6b3b2ccf20` passed standard CI (run #49199197873). ADRs 0029–0032 remain proposed and are not implementation authorization.  
**Baseline:** `main` at `7983c94fe4f78b687671b28be25bbd880d278aa4`  
**Work branch:** `assessment/independent-inference-gateway-baseline`  
**Scope:** Public contracts, HTTP routes, tenant identity, credential ownership/precedence, execution metadata, open ADRs and threat model.

## 1. Executive result

Phase 0 confirms that RuntimeOS has a small, well-defined public HTTP surface and a frozen task-oriented v1 contract. The source audit identified a P0 trust-boundary defect: request-body tenant fields were not bound to the tenant authenticated by the gateway API key. ADR-0028 is now implemented and verified; authenticated identity is authoritative, while body tenant fields are compatibility assertions only.

The implementation applies consistently to non-streaming, streaming and pipeline execution. The final-head standard CI run passed; no production configuration or deployment was changed.

## 2. Verified public API inventory

The shared route table is in `packages/gateway-runtime/src/dispatch.ts`; both Node and Vercel hosting use this same route implementation.

| Method and path             | Request                                                      | Response / transport                                                                    | Authentication and current notes                                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/execute`          | `ExecuteRequest`, validated by `executeRequestSchema`        | JSON `ExecuteResponse`; errors use `GatewayError` envelope                              | API key authentication, rate limit and cache. ADR-0028 now validates body tenant assertions against authenticated scope before cache lookup and orchestration.                                  |
| `POST /v1/execute/stream`   | `ExecuteRequest`; server forces `constraints.streaming=true` | SSE carrying `StreamChunk` payloads; post-header errors are framed as SSE data          | API key authentication and rate limit. ADR-0028 validates tenant before SSE headers. Client disconnect calls orchestrator cancellation; provider adapter contract has no AbortSignal parameter. |
| `POST /v1/execute/pipeline` | Pipeline wire schema in `validate-pipeline-request.ts`       | `PipelineResult`; each step result is an execution response or serialized gateway error | API key authentication and rate limit. ADR-0028 validates the pipeline tenant and passes authenticated scope to pipeline orchestration and its steps.                                           |
| `GET /v1/health`            | No request body                                              | Health JSON                                                                             | Operational endpoint; confirm intended public/private exposure before external multi-tenant launch.                                                                                             |

The following routes are not registered in the current router and must not be represented as implemented public endpoints: `/v1/tasks`, `/v1/usage`, and credential-management endpoints such as `POST/DELETE /v1/credentials`. Credential store/resolver functions exist internally; that is not equivalent to an authenticated public management API.

### Wire contract sources

| Contract          | Source of truth                                                  | Important properties                                                                                                                           |
| ----------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `ExecuteRequest`  | `packages/core-contracts/src/request.ts`                         | Required `task`, `input`, `tenant.organizationId`; optional constraints, preferences, request/correlation IDs. No provider or model field.     |
| `ExecuteResponse` | `packages/core-contracts/src/response.ts`                        | Output text/JSON/tool calls; token counts and estimated cost; execution provider ID, model class, latency, retries, failover; finish reason.   |
| `GatewayError`    | `packages/core-contracts/src/errors.ts`                          | Closed error-code enum and safe serialized envelope; additive `FORBIDDEN` code now represents authenticated authorization failures (ADR-0028). |
| `StreamChunk`     | `packages/core-contracts/src/streaming.ts`                       | Request ID, text/tool-call delta, done flag and optional finish reason.                                                                        |
| Pipeline request  | `packages/gateway-runtime/src/http/validate-pipeline-request.ts` | Pipeline ID, tenant and ordered steps; each step has a task and either direct input or inputFrom reference.                                    |
| Pipeline response | `packages/pipeline-orchestrator/src/types.ts`                    | Step results, total estimated cost, wall-clock latency and completion flag.                                                                    |

The public `ExecuteRequest` is frozen by ADR-0001. Additive optional fields and new error-code variants are the expected extension mechanism, but every contract change still needs an ADR and backward-compatibility tests. Do not silently add a required field or repurpose an existing field.

## 3. Contract compatibility decision

### Recommendation: preserve v1 and evolve additively

1. Keep `POST /v1/execute` task-oriented. Do not introduce provider-specific request fields into the v1 core shape.
2. Preserve existing request/response fields and semantics for clients that authenticate correctly and submit a tenant matching their API-key identity.
3. Introduce explicit model/provider pinning as a separate, optional execution constraint with strict policy semantics, not as a replacement for task-based routing. A caller pin is a hard constraint only when authorized by tenant policy; otherwise reject it. Never silently ignore a mandatory pin.
4. Keep normalized provider/model selection metadata in the response. Add optional fields for selected model identity, credential owner/reference class, route decision reason, usage source/accuracy, and terminal execution status only after privacy review and ADR approval.
5. Treat `estimatedCostUsd` as an estimate. Do not label it actual billed cost. Future usage contracts must distinguish provider-reported usage/cost from RuntimeOS estimates.
6. Preserve SSE as a distinct transport contract. Document event framing and terminal/error behavior; do not pretend it is an ordinary JSON response.
7. Generate OpenAPI from the existing Zod schemas and route inventory, consistent with proposed ADR-0027. Do not hand-maintain a second contract source.

A v2 endpoint is not justified solely to add optional fields. Introduce v2 only if the required semantics cannot be added compatibly, or if a materially different execution model is introduced.

## 4. Canonical identity and tenant authorization model

### Recommended identity hierarchy

- **Organization:** top-level customer/security boundary.
- **Workspace:** organization-owned grouping and policy boundary.
- **Project:** workload/application grouping within a workspace.
- **User:** human principal, when a request is genuinely user-attributed.
- **Application/service:** first-class non-human principal representing a consuming product or backend service.
- **Gateway key:** revocable authentication credential bound to exactly one principal and tenant scope; it is not itself the principal.

The current `ExecuteRequest.tenant` shape has organization, workspace, project and user identifiers, but no application/service principal. The current `AuthContext` contains tenant, role and a masked key ID; it has no stable principal ID or explicit application/service identity.

### Trust-boundary rule — required

**Authenticated identity is authoritative. Request-body tenant fields are untrusted input.**

For backward compatibility, retain the body tenant fields in v1 initially, but apply these rules on every execution route:

- Resolve the authenticated principal from the gateway key.
- Derive the effective tenant context from that authenticated principal, not from the body.
- If the body supplies tenant fields, require them to match the authenticated principal's permitted scope; reject mismatches. Do not use a mismatch as a reason to switch tenant context.
- Use the effective authenticated context for credential resolution, rate limiting, cache partitioning, usage/budget attribution, telemetry and audit.
- Apply the same enforcement to non-streaming, streaming and pipeline requests, including every pipeline step.
- Management APIs must authorize the action and resource scope independently; possession of a valid key is not blanket administrator authority.

### Authorization model

Roles currently declared are `org_admin`, `workspace_admin` and `member`. They are identity metadata only today; the auth middleware explicitly documents that it does not implement the policy-check step.

Before adding management APIs, define an action/resource permission matrix. At minimum distinguish:

- execute inference;
- inspect own application usage;
- manage project/workspace configuration;
- create, validate, rotate and revoke provider credentials;
- manage gateway client keys and service identities;
- inspect organization-wide usage, audit and policy;
- platform operator actions.

Default deny. Enforce authorization at route/action boundaries. Tenant administrators must not gain platform-wide privileges by implication. Cross-tenant access must fail even when a resource identifier is known.

### Contract/error recommendation

Implemented by ADR-0028: `FORBIDDEN` maps to HTTP 403 for authenticated callers whose requested tenant scope is not authorized. `CREDENTIAL_INVALID` remains for authentication failure; `INVALID_SCHEMA` remains for malformed requests.

## 5. Credential ownership and precedence

### Existing behavior verified

- Supported scopes: `user`, `project`, `workspace`, `organization`, `platform`.
- Default priority: user → project → workspace → organization → platform.
- Resolution short-circuits at the first matching scope.
- A resolved credential is passed to the provider adapter as a secret-bearing object; it must never be returned to the caller or logged.
- Credential registration encrypts before storage and records an audit event, but provider live-validation is explicitly a higher-level caller responsibility.
- Default runtime bootstrap currently constructs `InMemoryCredentialStore` and `AesGcmEncryptor(generateEncryptionKey())`; the generated key is process-local and unsuitable for durable production credential storage.

### Required ownership semantics

Every execution must have an explicit credential owner classification:

- platform-managed credential;
- organization/workspace/project/user BYOK credential;
- no eligible credential.

The owner classification and resolved scope should be available to internal metering/audit without exposing the credential itself. Do not use the raw secret, credential row ID or key material as a public response field.

### Precedence recommendation

Retain the configured most-specific-first priority for ordinary automatic routing, but make it explicit and observable internally. Add a request-level credential policy with at least these semantics:

- **BYOK required:** only credentials owned by the caller's authorized scope chain may be used. If none is available or valid, fail with a typed credential error. Never fall back to platform spend.
- **Platform allowed:** platform credentials may be used only where tenant/platform policy explicitly permits it.
- **Automatic:** use the configured precedence, with the selected owner recorded for attribution.
- **Pinned credential owner/scope:** permit only for authorized callers and only within their tenant hierarchy; never accept arbitrary credential row IDs from an untrusted caller.

A provider key supplied by a consumer application must never be passed through the request body. The application selects an allowed ownership policy; RuntimeOS resolves the secret internally.

### Rotation and validation

Credential lifecycle must include create, list-metadata, validate, rotate, revoke and status. Validation must call the provider adapter without leaking key material. Rotation must support overlap/rollback semantics without returning old or new plaintext. Audit records must capture actor, tenant, provider, scope, action, outcome and timestamp, never the secret.

## 6. Execution metadata baseline

Current response fields are retained. The target internal execution record should capture:

| Field                                   | Purpose                                                       | Exposure                                               |
| --------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------ |
| Request/correlation ID                  | Trace one execution across API, routing, adapter and provider | Public response may expose opaque IDs                  |
| Authenticated tenant and principal      | Security boundary and attribution                             | Tenant-safe identifiers only                           |
| Application/service ID                  | Attribute usage to the consuming application                  | Tenant-scoped                                          |
| Selected provider and model             | Reproducibility and support                                   | Public response policy-controlled; internal always     |
| Credential owner/scope                  | Correct spend ownership                                       | Internal by default; public coarse classification only |
| Route reason and constraints applied    | Explain why a provider/model was selected                     | Safe normalized explanation; no policy secrets         |
| Input/output usage                      | Metering                                                      | Distinguish reported, estimated and unavailable        |
| Cost amount and basis                   | Budgeting and reconciliation                                  | Never conflate estimate with invoice                   |
| Queue/provider/total latency            | SLO and diagnosis                                             | Policy-controlled                                      |
| Retry/failover/circuit state            | Reliability analysis                                          | Public normalized fields, detailed internal events     |
| Terminal outcome and finish reason      | Complete lifecycle accounting                                 | Public normalized outcome                              |
| Cancellation source and completion time | Resource cleanup and usage correctness                        | Internal event, optional public summary                |

Do not add prompt or model-output retention to this baseline by default. Payload logging requires a separate data-retention decision and explicit tenant controls.

## 7. Threat model and data classification

| Asset / boundary        | Threat                                                  | Required control / test                                                                                                                                             |
| ----------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gateway API keys        | Theft, replay, accidental log exposure                  | Store only hashes in durable key store; show plaintext once at creation; rotation/revocation; constant-time verification where applicable; redact headers and logs. |
| Tenant identity         | Caller changes body tenant to another customer          | Bind effective tenant to authenticated principal on every route; negative cross-tenant tests. P0.                                                                   |
| Provider BYOK secrets   | Plaintext leakage, wrong-scope lookup, key substitution | Envelope encryption/KMS, tenant-scoped store queries, strict authorization, no secret in responses/logs/traces, rotation tests.                                     |
| Credential precedence   | Silent platform fallback causes unexpected billing      | Explicit credential policy, owner attribution, hard failure for BYOK-required mode.                                                                                 |
| Prompts and outputs     | Sensitive business/user data in logs, traces or cache   | Data minimization, tenant-scoped cache, configurable retention, payload logging off by default.                                                                     |
| Usage and budget ledger | Tampering, replay, race conditions, lost spend          | Durable append-oriented records, idempotency, transactional/concurrency tests, reconciliation.                                                                      |
| Provider selection      | Policy bypass, unauthorized model/provider or region    | Hard eligibility constraints before optimization; deny-by-default allowlists and residency policy.                                                                  |
| Streaming/cancellation  | Client disconnect leaves provider work running          | Propagate cancellation through orchestrator and adapter transport; verify abort and resource cleanup.                                                               |
| Management endpoints    | Member invokes tenant-admin or platform action          | Explicit action/resource RBAC matrix and negative authorization tests.                                                                                              |
| Operational telemetry   | Tenant identifiers or secret-bearing objects leak       | Structured allowlisted attributes, redaction tests, access control and retention.                                                                                   |

### Data classes

- **Secrets:** gateway keys, provider API keys, encryption material. Highest sensitivity; never logged or returned.
- **Tenant/security metadata:** organization/workspace/project/user/application IDs, roles, credential scope, policy. Restricted; tenant-isolated.
- **Inference payloads:** prompts, context, outputs, tool arguments. Potentially confidential; no default durable retention.
- **Operational metadata:** request IDs, provider/model IDs, latency, retry counts, normalized usage/cost. Restricted and tenant-attributed.
- **Audit records:** actor, action, target, outcome and time. Durable, append-oriented and access-controlled.

## 8. Open ADR register and Phase 0 recommendations

This section does not silently ratify existing Proposed ADRs. The Architecture Review Board must decide them before dependent implementation changes.

| ADR                                             | Current status          | Phase 0 action                                                                                                               |
| ----------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| ADR-0004 — provider cancellation primitive      | Proposed draft          | Decide AbortSignal propagation through `ProviderAdapter.invoke` and `invokeStream`; required for true provider cancellation. |
| ADR-0005 — backoff configuration mismatch       | Proposed                | Confirm config source and behavior before reliability/config wiring.                                                         |
| ADR-0006 — policy engine config dependency gap  | Proposed                | Decide how policy config reaches the policy engine without violating package boundaries.                                     |
| ADR-0007 — stream manager signature gap         | Proposed                | Confirm stream lifecycle contract alongside cancellation.                                                                    |
| ADR-0009 — middleware config gap                | Proposed                | Decide config/authorization extension seam; do not add management APIs before RBAC.                                          |
| ADR-0010 — reliability config unconsumed        | Proposed                | Decide how configured retry/circuit/health policy is consumed.                                                               |
| ADR-0018 — policy context strategy decision     | Accepted                | Preserve current compatibility; identify any required follow-up separately.                                                  |
| ADR-0019 — milestone definition conflict        | Proposed                | Review only if Phase 0 scope or implementation sequencing depends on it.                                                     |
| ADR-0020 — runtime profile read-sites gap       | Proposed                | Resolve before promising profile-driven behavior.                                                                            |
| ADR-0022 — budget durability and precedence     | Accepted                | Implement durable ledger in Phase 1; preserve DB as source of truth.                                                         |
| ADR-0025 — budget provider ID/exclusion gap     | Proposed                | Decide carrier/placement before claiming provider exclusions are enforced.                                                   |
| ADR-0026 — budget spend recording scope         | Accepted                | Current decision scopes recording to successful non-streaming execute; Phase 0 flags streaming as a gap to resolve.          |
| ADR-0027 — OpenAPI generation                   | Proposed recommendation | Adopt generated contract publication from existing Zod schemas; no hand-maintained OpenAPI.                                  |
| ADR-0028 — authenticated tenant binding         | Accepted                | Implemented and CI-verified; authenticated scope is authoritative on all execution routes.                                   |
| ADR-0029 — application/service principals       | Proposed recommendation | Decide stable workload principals, key lifecycle and validated delegated human identity.                                     |
| ADR-0030 — authorization action/resource matrix | Proposed recommendation | Approve default-deny permissions, tenant resource ancestry and separate platform-operator authority.                         |
| ADR-0031 — credential ownership/fallback        | Proposed recommendation | Decide BYOK-required, platform-allowed and automatic modes; no implicit platform-spend fallback.                             |
| ADR-0032 — provider/model selection constraints | Proposed recommendation | Decide authorized hard pins, candidate filtering and fallback semantics; task routing remains default.                       |

### New decision records required

1. **Authenticated tenant binding (ADR-0028):** accepted and implemented. Body tenant fields are compatibility assertions; authenticated identity supplies effective scope, and mismatches return 403.
2. **Application/service principal (ADR-0029):** still proposed; define first-class non-human consumer identity and its relation to organization/workspace/project, gateway keys and usage attribution.
3. **Authorization matrix (ADR-0030):** still proposed; define default-deny action/resource permissions and resource ancestry before management APIs.
4. **Credential ownership policy (ADR-0031):** still proposed; decide BYOK-required, platform-allowed and automatic modes, including no-silent-fallback semantics.
5. **Execution contract extension (ADR-0032):** still proposed; decide optional explicit model/provider pinning semantics, authorization, capability validation and response metadata. Preserve task routing as the default.
6. **Usage/cost provenance:** define reported vs estimated usage/cost and streaming accounting before publishing a usage API.

## 9. Phase 0 exit criteria

| Gate                                                           | Status                  | Evidence / next action                                                                                                                                                                   |
| -------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public route inventory grounded in route registration          | Complete                | Four registered routes documented; deferred routes explicitly listed.                                                                                                                    |
| Request/response/error/SSE/pipeline contracts mapped           | Complete                | Zod/type source files identified and summarized.                                                                                                                                         |
| v1 compatibility approach documented                           | Recommendation recorded | Requires ADR approval before contract edits.                                                                                                                                             |
| Authenticated tenant binding defined and enforced              | Complete                | ADR-0028 accepted; execute, stream and pipeline enforce authenticated tenant scope. Mismatches return 403; omitted child scope is inherited. Latest standard CI run #49199197873 passed. |
| Full principal and action/resource authorization model defined | Partially met           | Tenant binding is implemented; first-class application/service principals and default-deny RBAC remain proposed in ADR-0029 and ADR-0030.                                                |
| Credential precedence and owner semantics documented           | Recommendation recorded | Existing order documented; BYOK-required and no-fallback semantics need ADR.                                                                                                             |
| Execution metadata requirements documented                     | Complete as target      | Extend only through approved additive contracts/internal records.                                                                                                                        |
| Open ADRs reviewed                                             | Complete as inventory   | Decisions remain with Architecture Review Board.                                                                                                                                         |
| Threat model and security test plan documented                 | Complete as baseline    | Convert to executable tests in the implementation cycle.                                                                                                                                 |
| No unresolved P0 ambiguity before durable control-plane work   | Partially met           | Tenant binding is decided and implemented. Application/service principal and credential ownership policy remain separate design decisions.                                               |

## 10. Security regression tests required before proceeding

1. API key for tenant A with body tenant A succeeds.
2. API key for tenant A with body tenant B is rejected before cache, credential resolution, provider invocation, usage recording or budget accounting.
3. API key for tenant A with a partial body tenant that attempts to widen scope is rejected.
4. Same tenant-binding tests cover execute, stream and pipeline routes.
5. Pipeline steps cannot override pipeline-level authenticated tenant.
6. Rate limiting, cache keys, credential resolution, telemetry and spend records all use the same effective authenticated tenant.
7. Member cannot invoke tenant administration or credential lifecycle actions.
8. Workspace admin cannot cross workspace boundaries or perform organization/platform operations.
9. BYOK-required execution fails closed if no eligible BYOK credential exists; it never falls back to platform credentials.
10. No API key or provider secret appears in response bodies, structured logs, traces, error details or audit records.
11. Client disconnect propagates cancellation to provider transport and confirms provider work terminates.
12. Concurrent spend recording and budget evaluation preserve the configured limits and durable ledger semantics.

## 11. Scope boundary

RuntimeOS owns inference execution, identity enforcement, provider/credential selection, reliability, usage attribution, governance and operational evidence. It does not own consumer application workflows, meeting intelligence domain logic, product-specific prompts, business data models or durable business-process orchestration.

The first consumer integration must prove that a separate application can authenticate and invoke RuntimeOS without RuntimeOS knowing the application's domain.

## 12. Implementation update — authenticated tenant binding

ADR-0028 has been accepted and implemented on this branch:

- `FORBIDDEN` is an additive gateway error mapped to HTTP 403.
- Shared `resolveAuthenticatedTenant()` validates every supplied body tenant field against the API-key identity and returns the complete authenticated tenant context.
- Omitted workspace/project/user identifiers are inherited from authentication. A caller cannot introduce a child scope not granted by the key.
- Non-streaming middleware uses the effective tenant for cache lookup, downstream execution and cache storage.
- Streaming validates the tenant before opening the SSE response and passes the effective tenant to the orchestrator.
- Pipeline execution validates once at the pipeline boundary and passes the effective tenant to every step through the pipeline orchestrator.
- Regression tests cover cross-organization mismatch on all three routes, unauthorized child-scope widening, and inheritance of authenticated child scope.

The latest documentation-head standard CI run #49199197873 passed formatting, workspace build, dependency graph/boundary checks, lint, typecheck and tests with coverage. This is repository CI verification only; it does not constitute live-provider validation, load/security testing, operational readiness or production release certification.

## 13. Verification boundary

This document is based on source inspection of the named `main` baseline and the repository's ADRs. It does not claim local test execution, live provider validation, load/security testing or deployment certification. Those remain explicit implementation and verification tasks.
