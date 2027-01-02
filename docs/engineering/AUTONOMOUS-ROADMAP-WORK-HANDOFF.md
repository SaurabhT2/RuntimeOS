# RuntimeOS autonomous roadmap execution handoff

**Updated:** 2027-01-02  
**Repository:** SaurabhT2/RuntimeOS

**Purpose:** Let another ChatGPT or agent window continue roadmap engineering
independently. The next agent should use repository evidence and existing
decisions, not ask the user to restate the strategy or perform routine work.

## 1. Mandatory session bootstrap

1. The persistent Vercel named sandbox is unavailable until
   2027-02-01. Do not attempt to resume or replace it before then.
2. Work directly against the GitHub repository
   https://github.com/SaurabhT2/RuntimeOS using the connected GitHub
   operations and GitHub Actions. Do not rely on a local clone or Vercel.
3. Before editing, inspect the current main SHA, relevant source, tests,
   process notes, dependency boundaries and recent CI evidence.
4. Follow the repository main-only operating rule. Publish atomic commits
   directly to main with an expected-SHA check; do not create branches or PRs.
5. Never discard user or prior-agent changes. GitHub main is the durable source
   of truth; verify every publication and exact-SHA Actions result.
6. Read this handoff, the relevant requirement process note,
   docs/roadmap/90-percent-completion-plan.md, current architecture, source,
   tests and recent CI evidence.

The named sandbox is persistent, but sessions can stop or expire. Resume it when
needed. GitHub is the durable source of truth. Publish important work; do not
rely only on a sandbox snapshot.

## 2. Existing process records

- R-01: docs/engineering/R-01-implementation-process.md â PostgreSQL model
  registry, implementation sequence, CI corrections, merge evidence and
  hosted-workspace publication recovery.
- R-02: docs/engineering/R-02-implementation-process.md â durable credential
  store, production encryption policy, schema migration and validation procedure.
- R-03: docs/engineering/R-03-implementation-process.md â Redis shared state,
  environment-propagation root cause, corrective commits and executed test
  evidence.

These records are mandatory reading. Reuse their patterns, but verify current
source and CI rather than copying historical assumptions blindly.

## 3. Consolidated R-01/R-02/R-03 position

### R-01 â Durable model registry

- PR #11, merge commit
  d36dfadd4e53ba994215d376eb2f124f30e7da77.
- Actions run #294, ID 52915843047, passed, including executed PostgreSQL 16
  integration testing.
- State: implemented; validation is not fully closed.
- Caveat: the R-01 process note records schema-qualification and
  production-deployment evidence gaps. Do not mark VERIFIED until closed.

### R-02 â Durable credential store

- Implementation commit cbcaa25; Actions run #300 passed.
- Evidence covers encrypted persistence, tenant isolation, compare-and-swap
  rotation, expiry, revocation, migration/legacy preservation and
  separate-process persistence.
- State: VERIFIED for repository acceptance criteria.
- Caveat: live Vault Transit smoke testing is an external operational check.
  Never claim it ran without endpoint-backed evidence.

### R-03 â Shared distributed state

- Final implementation commit af1afebaf6ffab9e216582700f166fc0cf57c0d8.
- Actions run #316, ID 52975976481, passed.
- Redis shared-state suites: middleware 2/2 and reliability 4/4 passed.
- State: implemented and CI-passed.
- Three unrelated conformance tests were skipped. Do not claim zero skips
  repository-wide.

## 4. Autonomous execution contract

The agent owns the engineering loop. Do not ask the user which file to inspect,
which command to run, how to debug a normal CI failure, or to perform routine
shell/GitHub operations that connected tools can perform. Do not wait for
step-by-step direction when autonomous roadmap execution is in scope.

For each open requirement:

1. **Discover:** Read canonical acceptance criteria and inspect implementation,
   composition roots, configuration, migrations, tests, CI workflow and Git
   history.
2. **Plan:** Identify the actual acceptance gap, likely root cause, affected
   files, dependencies, risks and a targeted test strategy. Prefer
   evidence-based fixes over speculative trial-and-error.
3. **Implement:** Complete code, schema, configuration, tests and docs
   end-to-end. Preserve architecture and backwards compatibility unless
   acceptance requires a change.
4. **Validate:** Run focused tests first, then format, dependency graph, build,
   lint, typecheck and full coverage/CI as appropriate. Exercise real
   service-backed tests with required services and environment variables.
5. **Diagnose:** Read relevant logs, isolate the failing layer and fix root
   cause. Do not weaken assertions, thresholds, tenant isolation or acceptance
   criteria just to make CI green.
6. **Prove closure:** Re-run affected tests and full CI after the final code
   change. Inspect job steps and test counts to prove critical tests executed,
   rather than skipped.
7. **Publish:** Commit coherent changes, push/merge to main under repository
   policy, and verify the exact published SHA and successful Actions run. A
   local commit is not completion.
8. **Update records:** Update the requirement process note, roadmap status and
   dated evidence trail with exact SHA, PR, workflow run number/ID, tests,
   counts and remaining caveats.
9. **Continue:** Move to the next open requirement without waiting for the user
   to say âcontinueâ when autonomous execution is in scope. Reassess
   dependencies and do not close dependent work prematurely.

## 5. Evidence and status discipline

- **Planned:** no implementation evidence.
- **In progress:** implementation incomplete or changing.
- **Implemented:** source, configuration or migration exists, but required
  validation is incomplete.
- **Validated:** relevant acceptance tests executed and passed; identify any
  untested criteria.
- **VERIFIED / closed:** every repository-level acceptance criterion has
  executed evidence and the roadmap closure rule is met.
- **Blocked (external):** use only for a concrete unavailable dependency, such
  as a required production Vault endpoint or credential. Continue all
  independent work and state exactly what is missing and why existing
  connected tools cannot obtain it. Ordinary engineering uncertainty is not a
  user blocker.

A green workflow summary is insufficient. Confirm tested commit, job steps,
test names/counts, service health, environment propagation, migrations and
artifacts. Distinguish unit, integration, skipped, local and CI tests. Do not
claim production deployment or live external-system validation based only on
disposable CI infrastructure.

## 6. Validation baseline

Run focused package tests first, then the repository scripts:

    pnpm format:check
    pnpm graph:check:ci
    pnpm build
    pnpm lint
    pnpm typecheck
    pnpm test:coverage

For PostgreSQL, Redis or Vault-backed tests, confirm the service is provisioned
and healthy and that the connection environment reaches the package process.
A skipped integration test is not a pass.

## 7. Guardrails

- Follow RuntimeOS architecture and dependency boundaries; inspect source
  before introducing abstractions.
- Preserve tenant isolation, secret handling, encryption, migration safety,
  concurrency semantics and failure behavior.
- Never expose credentials, tokens, private keys or secret environment values
  in logs, commits or reports.
- Do not run destructive production migrations, delete data, revoke credentials
  or perform irreversible actions without required authorization. Prefer
  disposable CI/test infrastructure.
- Never invent evidence. If a test did not execute, say so and fix the reason
  where possible.
- Do not repeatedly rerun unchanged failures. Extract the failure, trace root
  cause, make a targeted correction, then rerun.
- Avoid broad unrelated refactors while closing a requirement.

## 8. End-of-session report

Report:

1. Requirement(s) closed and exact status.
2. Main commit SHA and PR URL.
3. CI run number, run ID and URL; identify the tested SHA.
4. Key test suites and executed/pass/skip counts.
5. Remaining gaps, external blockers or none.
6. Process note and roadmap files updated.
7. Next requirement autonomously selected and its dependency/reason, unless
   the programme scope is complete.

The user should not have to reconstruct the work or repeat the strategy in
another window. Keep this handoff and the per-requirement process notes current
after every meaningful completion.

## R-04 â Application/service identity (VERIFIED)

- **Final tested main commit:** `b70afede9eb8f32757be31237849d6f74fb97e7e`.
- **CI evidence:** [Run #328 / ID 53018478444](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53018478444) passed against that exact commit.
- Durable identity is wired through `AuthMiddleware`, the shared middleware pipeline, streaming and pipeline routes, gateway-server and the Vercel adapter.
- Application principals use immutable UUID IDs, explicit tenant-scoped permission grants, HMAC-verifier-backed audience-bound keys, expiry, revocation, last-used tracking and principal enable/disable.
- Production rejects `GATEWAY_API_KEYS_JSON`; configure `DATABASE_URL` and a stable `GATEWAY_IDENTITY_PEPPER` (at least 32 UTF-8 bytes). Apply `pnpm --filter @ai-gateway/gateway-server migrate:identities` before startup.
- The current identity migration uses the database's configured search path. Before a shared-database rollout, explicitly reconcile `runtimeos` schema ownership and dedicated database-role grants; CI used an isolated PostgreSQL database.
- PostgreSQL integration suite executed **3/3 tests**. Redis regression suites passed: middleware **2/2**, reliability **4/4**. Three unrelated conformance tests were skipped; do not claim repository-wide zero skips.
- Operator provisioning and lifecycle commands are provided by `pnpm --filter @ai-gateway/gateway-server identity:admin`; see the R-04 process note for safe key overlap/rotation.
- R-04 closes repository-level principal identity and credential lifecycle acceptance. It does **not** close the full R-05 RBAC action/resource matrix or R-06 cross-tenant policy suite. Continue those separately.

## R-05 â Complete action/resource RBAC (VERIFIED)

- **Implementation commit:** `39c27eab749073bb31ba1aaa4a63a743b71a7fc4`; **latest main commit:** `42e270278344166d0401104fa63f554d264cbd74`.
- Implemented the ADR-0030/ADR-0036 default-deny action/resource evaluator for inference, execution history, usage, policy, project, gateway keys, credentials, audit and principal resources. Unknown actions, mismatched resource types, malformed ancestry, missing grants and cross-scope requests deny.
- Human `org_admin`, `workspace_admin` and `member` role matrix is explicit and action-specific. Application principals do not inherit human roles; each action requires an explicit grant at the exact organization/workspace/project scope. `*_own` requires exact principal ownership.
- Application execution now requires both `inference.execute` and `credential.resolve`; the second is checked before provider credential lookup and never grants secret-read access. Execution, stream and pipeline routes use the same authorization entry point. Denials emit redacted security log/metric fields.
- **Local validation:** `pnpm format:check`, `pnpm graph:check:ci`, `pnpm build`, `pnpm lint`, `pnpm typecheck` and `pnpm test` all passed. Graph check: 454 modules / 916 dependencies, no violations. Middleware suite: 112 passed / 2 Redis integration skips; gateway-server: 42 passed / 5 PostgreSQL-backed integration skips; gateway-runtime full suite/build passed.
- **Vercel production builds:** runtime-studio and gateway both reached READY for the tested main commit. Gateway `GET /v1/health` returned HTTP 500 at bootstrap because the gateway Vercel project has no project-level `REDIS_URL`, which production config requires. Do not fabricate or create a Redis URL; configure the existing shared Redis service under separate R-03/R-08 deployment work before production request-path smoke.
- **GitHub Actions:** run [#340](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53094547641) succeeded end-to-end. Format, build, all migration steps, dependency graph, lint, typecheck, test-with-coverage and coverage upload passed. Middleware: 114 passed; gateway-server: 47 passed including all 3 PostgreSQL-backed identity-store integration tests; gateway-runtime: 120 passed. R-05 is VERIFIED.
- **Separate live deployment blocker (R-03/R-08):** gateway `GET /v1/health` returns HTTP 500 because project-level `REDIS_URL` is absent. Do not invent a value; configure the existing Redis service before production request-path smoke.
- **Next requirement:** R-06 â exhaustive cross-route application isolation. Keep R-05 policy as the single authorization source; R-06 must verify organization/workspace/project/application/user scope across execute, stream, pipeline, credential resolution and usage without weakening R-05.

## R-06 â Tenant/application isolation (VERIFIED)

- R-05's `AuthorizationService` remains the single authorization authority. Execute, stream and pipeline bind body tenant assertions to the authenticated tenant and authorize before provider execution.
- Audit found a real application isolation defect: response cache keys omitted principal identity. R-06 passes `AuthContext` into cache get/set and keys on stable principal identity in addition to tenant scope and request content. Tenant-independent cache mode still preserves principal isolation. Tenant/principal tuple encoding is structured to avoid delimiter collisions.
- Negative tests cover ungranted workspace/project/user assertions on execute, stream and pipeline; direct organization/workspace/project/user binding; application grant separation; cache principal separation and API-key rotation; credential isolation across all four tenant credential scopes; usage owner/scope authorization.
- GitHub Actions [run #345](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53098109959) passed end-to-end: format, build, all migrations, graph, lint, typecheck, full test-with-coverage and coverage upload. Middleware 124 passed (Redis integration executed); gateway-runtime 129 passed; gateway-server 47 passed (including all 3 PostgreSQL-backed identity-store integration tests); credential-resolver 185 passed; reliability 46 passed.

- Current process note: `docs/engineering/R-06-implementation-process.md`. Main implementation commit: `c516aa0ad0310ac3152c338fd72bdaf560362e7b`; final R-06 documentation commit follows this verification record.
- Usage authorization is present in the policy matrix, but there is no public usage HTTP route in the current route table. Future usage endpoints must call `authorizeResource` before data access.

## R-07 â Secret manager integrations (VERIFIED)

- The production gateway composes PostgreSQL credential storage with EnvelopeEncryptor and VaultTransitKeyEncryptionProvider. Startup performs an actual Transit wrap/unwrap probe before bootstrap/listen; missing or unusable Vault configuration fails closed.
- CI [run #353](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53102126994) passed the full repository workflow, including a separate direct-Vitest live Vault Transit integration step. The generated least-privilege token successfully encrypts/decrypts and is denied key rotation; admin rotation, old-envelope decrypt and rewrap to the new key version all passed.
- Both temporary CI Vault tokens are generated per run and masked in logs. CI uses a disposable Vault dev server; no production Vault endpoint, production secret or infrastructure was changed.
- Vercel Gateway and Runtime Studio checks both report SUCCESS for implementation commit a1fca6807825b65c684d79061599893353c3c306.
- Process note: docs/engineering/R-07-implementation-process.md. R-07 is VERIFIED for repository implementation and CI acceptance. Production still needs deployment-owned Vault configuration. AWS/Azure/GCP KMS adapters are not shipped; the provider-neutral interface is the extension seam.

## R-08 â Runtime configuration control (IMPLEMENTED_UNVERIFIED)

The R-08 implementation and operating procedure are recorded in
`docs/engineering/R-08-implementation-process.md`. PostgreSQL-backed versioned
configuration is now wired into both production gateway composition roots;
configuration candidate validation, append-only version/audit history, atomic
activation/rollback, explicit operator commands and fail-closed production
startup are implemented. Local unit/build/lint/typecheck evidence is recorded
in the process note. PostgreSQL service-backed integration and the full CI run
remain the verification gate; do not mark R-08 `VERIFIED` until those tests
execute (not skip) and the workflow passes on the exact published commit.

## R-10 â RuntimeOS client SDK (VERIFIED)

- Current baseline: R-09 merge `4ebc4764802d9b953efc1f8fcf711c0a4d31ef90`.
- Implementation: `packages/client-sdk` (`@ai-gateway/client-sdk`), a typed TypeScript Fetch client over `@ai-gateway/core-contracts`.
- Capabilities: static/dynamic bearer auth, canonical execute request, SSE async-iterable streaming, timeout and AbortSignal cancellation, normalized typed errors, request IDs and telemetry lifecycle hooks.
- Documentation/design: ADR-0039 and `docs/engineering/R-10-implementation-process.md`; integration usage in `packages/client-sdk/README.md`.
- Validation: 7/7 focused unit tests passed; package lint, typecheck and build passed. Full GitHub Actions run #382 passed: format, build, database migrations, Vault Transit integration, dependency graph, lint, typecheck, full coverage suite and live R-07 integration.
- Publication: PR #14 squash-merged to `main` as `0c97f72dedf12e3d669c5a770f297842ec56ff30`. Verified merged main contents and successful CI on exact PR head.

## R-11 â Ollama provider adapter (IMPLEMENTED; full CI pending)

- Added `packages/providers/ollama` (`@ai-gateway/ollama`) implementing the existing `ProviderAdapter` contract.
- Native Ollama `/api/chat` request/response and NDJSON streaming; `/api/tags` health check; normalized usage, tool calls, finish reason and typed errors; timeout/early-stream cancellation; operator-configurable capabilities and local cost estimates.
- Added ADR-0040 and `docs/engineering/R-11-implementation-process.md`.
- Focused validation: 9 adapter unit tests passed; shared conformance suite 9 passed / 3 intentionally skipped (optional failure-injection hook scenarios); package coverage 99.56% statements/lines, 87.62% branches, 100% functions; package lint, typecheck and build passed.
- No live Ollama daemon/model or GPU deployment is claimed; fixtures are the CI provider contract test.
- Full GitHub Actions CI run #389 passed on the exact main commit `4578dcc4f6df2124e360b733c974e3db3ee66512`, including format, full workspace build, database migrations, Vault Transit integration, dependency graph, lint, typecheck and full coverage suite with Redis/PostgreSQL services. Main-branch source and lockfile were fetched and verified.

## R-12 / R-13 — Qwen catalogue and explicit model selection (2027-01-01)

- R-12 Qwen catalogue implementation is in the current main workstream; details and acceptance evidence are maintained in `docs/engineering/R-12-implementation-process.md`.
- R-13 explicit selection implementation is maintained in `docs/engineering/R-13-implementation-process.md` and follows accepted ADR-0036 section 6.
- Qwen local catalogue entries are disabled by default until the operator verifies the exact Ollama tag and host capacity. Never enable them merely because the adapter package exists.
- Explicit provider/model selection is a hard candidate filter, not a soft preference. Provider-only pins retain same-provider fallback; provider+model/alias pins must not fall back to another model/provider.
- Automatic routing remains the default. All pinned requests still pass through existing authz, credential, budget, rate and adapter controls.

## R-14 through R-18 — routing, registry, providers and policy (2027-01-01)

- R-14 automatic model selection: hard p99 latency eligibility, shared per-decision health snapshots, unhealthy-provider exclusion and fail-closed no-healthy-candidate behaviour. See docs/engineering/R-14-implementation-process.md.
- R-15 capability/model registry: explicit modality and embedding metadata, backward-compatible defaults, registry modality/embedding filters and task capability declarations. See docs/engineering/R-15-implementation-process.md.
- R-16 provider discovery/conformance: credential-injected health discovery reports into the shared health monitor; Groq, NVIDIA NIM, Ollama and Mistral all run the shared conformance suite. Fixture CI does not assert live provider reachability. See docs/engineering/R-16-implementation-process.md.
- R-17 additional provider: Mistral adapter is packaged, tested and registered in gateway bootstrap. The Mistral Small 4 model entry remains disabled until a deployment provisions and verifies a Mistral credential. See docs/engineering/R-17-implementation-process.md.
- R-18 policy enforcement: production gateway requires trusted principal/scope context for single, streaming and pipeline inference; default-deny and stable audit reasons are enabled. R-19 model allowlists and R-20 capability access grants remain separate.
- All local workspace gates passed on the implementation worktree. Published to `main` as `03b9b080276bcf433257c771ca812c8cb2d751dc`; GitHub Actions run [#399 / ID 53149655100](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53149655100) passed on that exact commit, including format, build, PostgreSQL migrations, dependency graph, lint, typecheck, full coverage, live Vault Transit verification and coverage upload.

## R-20 — Capability access policy (2027-01-01; VERIFIED)

- Implemented a separate default-deny capability authorization boundary in `packages/policy-engine/src/capability-access-policy.ts`; it is independent of R-05/R-18 principal/action RBAC and R-19 model allowlists.
- Tenant baselines are mandatory. Workspace/project, human-role and immutable-principal rules intersect the baseline; explicit denies override. Reasoning-depth and context-window ceilings are enforced.
- The Policy Engine resolves the task capability set through the shared Capability Registry even with Strategy Layer disabled. Capability checks run before candidate selection. Caller requirements never grant permission; unmapped tasks fail closed.
- Both gateway-server and Vercel adapter configuration use `CAPABILITY_ACCESS_POLICIES_JSON`; production PostgreSQL identity mode requires the policy in both hosts. Redacted allow/deny decisions emit `policy.capability_access.decision` telemetry. Policy changes require restart; no production env or tenant policy was changed.
- Local validation passed: policy-engine 127/127 (96.56% statements/lines, 91.14% branches, 100% functions); gateway-runtime 134/134; gateway-server 47 passed / 7 PostgreSQL integration tests locally skipped; vercel-adapter 28/28. GitHub Actions #410 / ID 53158047122 passed on code-bearing main commit `22284eb777217653948db153bfb2a66746900bca`: gateway-server 54/54 (PostgreSQL-backed suites executed), full build/lint/typecheck/coverage, migrations, dependency graph and live Vault Transit verification.
- The R-20 process record is `docs/engineering/R-20-implementation-process.md`. R-20 is verified; proceed to R-21 without reopening R-01–R-20 unless a regression is found.

## R-21 — Credential ownership/fallback policy (VERIFIED)

- Implemented explicit owner hierarchy: user → project → workspace → organization. Fallback transitions are ordered and can only move toward broader ownership scopes; `CREDENTIAL_PRIORITY` is only a candidate-scope allow-list.
- Platform fallback is disabled by default and requires both `allowPlatformFallback: true` and an explicit `platform` transition for each permitted owner scope. Both gateway-server and Vercel adapter accept `CREDENTIAL_FALLBACK_POLICY_JSON`; when absent, the `GatewayConfig` policy is used.
- Gateway Runtime injects the policy into `DefaultResolutionChain`. Invalid transitions and invalid owner identifiers fail closed. Policy is snapshotted at chain construction.
- Trace/audit detail contains owner scope, attempted scopes, policy-blocked scopes and selected scope. No credential key or reference is emitted. Existing tenant-scoped store checks remain in force.
- Local full-workspace validation passed: format, dependency graph (494 modules / 983 dependencies), build (32 tasks), lint, typecheck (58 tasks), and full coverage suite. Focused results: Config 51/51; Credential Resolver 195 passed / 1 skipped (95.21% statements, 91.64% branches, 98.59% functions); Gateway Runtime 136/136; Gateway Server 49 passed / 7 skipped (PostgreSQL integration prerequisites unavailable locally); Vercel Adapter 30/30.
- No production credential or deployment environment values were changed. If shared platform credentials are intentionally required, configure the explicit policy variable in the relevant host; otherwise the secure default remains platform-deny.
- Published directly to `main` (no feature branch or PR). R-21 is VERIFIED at 100% implementation / 100% validation for repository-level acceptance. No production credentials, environment values, tenant policies or deployments were changed; platform fallback remains disabled by default.

## R-22 — Budget enforcement configuration (VERIFIED)

- Both deployment applications now parse and validate BUDGET_POLICIES_JSON and BUDGET_ENFORCEMENT_MODE. The default is shadow.
- Enforcing mode requires at least one policy, the Strategy Layer enabled, and an explicitly injected durable ledger. Bootstrap rejects missing prerequisites; the in-memory ledger is never used for enforcing mode.
- The deployment apps do not yet supply a durable ledger adapter. Enforcing mode therefore remains unavailable in those hosts until R-24 closes the durable persistence requirement. No production settings were changed.
- Process record: docs/engineering/R-22-implementation-process.md.

## R-23 — Budget action routing (VERIFIED)

- BudgetEnforcer checks every configured provider cap before provider selection. switch_provider returns the breached provider IDs; without that action, a cap breach blocks. Tenant-wide block takes precedence.
- The immutable StrategyDecision carries the complete BudgetDecision into PolicyContext. The gateway composition root registers budgetProviderExclusionRule alongside preferredProvidersRule.
- The routing rule hard-filters excluded providers and never restores them. A live gateway-runtime integration test records Groq spend above its cap and confirms the next distinct request is dispatched to NVIDIA NIM. Excluding every candidate fails closed with ALL_PROVIDERS_UNAVAILABLE.
- ADR-0025 is accepted and records the carrier decision.
- Process record: docs/engineering/R-23-implementation-process.md.

## R-22/R-23 local validation gate

Before publication, the full workspace validation completed successfully:
format check; build (32/32 tasks); lint (58/58); typecheck (58/58);
dependency graph (501 modules / 975 dependencies); and coverage tests
(55/55 tasks). Focused suites passed: Budget Governance 44, Strategy Layer
57, Gateway Runtime 138, Gateway Server 51 passed / 7 skipped, and Vercel
Adapter 32. Hosted GitHub Actions passed on commit
a8037e8f813a5f6a029b4f0ccba359f4f76026f0:
https://github.com/SaurabhT2/RuntimeOS/actions/runs/53184202416.
R-22 and R-23 are now verified and closed.


## 9. Current release position — 2027-01-02

- **R-35:** Complete and CI-validated. Conditional pipeline execution and
  request hardening are published on `main`; the R-35 process record contains
  exact implementation and closeout commits.
- **R-36:** Complete and CI-validated on implementation commit
  `5493d62098468311f87d4e1ec137eec85baf7427`, GitHub Actions run #499 /
  ID `53320523910`. All 30 workflow steps passed. Focused suites: agent
  runtime 14/14, gateway bootstrap 33/33, gateway-server config 40/40 and
  Vercel config 21/21. See
  `docs/engineering/R-36-implementation-process.md`.
- R-36 provides bounded DAG dispatch, exact-scope default-deny agent task
  authorization, active manifest-version checks, concurrency/timeouts,
  cancellation propagation to the provider adapter, run-scoped dependency
  output isolation, immutable terminal records, aggregate cost accounting and
  trace propagation through the shared RuntimeOS execution orchestrator.
- Agent task policy configuration is supplied through
  `AGENT_TASK_ACCESS_POLICIES_JSON` and the required
  `AGENT_TASK_POLICY_VERSION`. Missing policy is default-deny.
- **R-37:** Complete and CI-validated on exact main commit
  `2e254906897c3039fc41383875e98458e49d5021`, GitHub Actions run #507 /
  ID `53328189606`. Focused suites passed: tool-runtime 6/6,
  agent-runtime 15/15 and gateway-runtime 166/166. Full format, build,
  migration, container, dependency graph, lint, typecheck, coverage and live
  Vault Transit checks passed. See
  `docs/engineering/R-37-implementation-process.md`.
- R-37 adds a version-addressed tool registry and a fresh exact-scope
  authorization decision for each invocation. Tool input/output validation,
  deadlines/cancellation, run-scoped replay protection and redacted audit are
  enforced. Audit and replay state are process-local by default; production
  hosts must inject durable audit and authoritative policy adapters.
- **R-38 is next:** durable run storage, checkpointing, restart recovery and
  resume. Agent run/output state remains process-local.
- **R-34 remains separate:** reproducible deployment and production rollout
  acceptance. CI container smoke tests are not production deployment evidence.
