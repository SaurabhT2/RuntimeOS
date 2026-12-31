# RuntimeOS R-01 implementation process: PostgreSQL model registry

**Date:** 2026-12-31  
**Repository:** `SaurabhT2/RuntimeOS`  
**Merged PR:** [#11 — R-01: wire PostgreSQL model registry into gateway startup](https://github.com/SaurabhT2/RuntimeOS/pull/11)  
**Merge commit:** `d36dfadd4e53ba994215d376eb2f124f30e7da77`  
**Validation run:** [GitHub Actions run ID 52915843047](https://github.com/SaurabhT2/RuntimeOS/actions/runs/52915843047) (workflow run number 294)

## 1. Purpose and operating rules

R-01 acceptance requires a production-capable persistent model registry, migrations, provider/model identity, safe updates and persistence across process restart. The repository already contained a PostgreSQL adapter; the missing work was to connect it to the gateway's real composition root and prove it against PostgreSQL.

Keep these distinctions explicit:

- Existing adapter source is not proof that the running gateway uses it.
- A migration file is not proof that a migration was applied.
- A unit test or integration-test source file is not proof that the test executed.
- A test that is skipped because an environment variable did not reach the test process is not passing evidence.
- A passing disposable-database CI test is not production deployment evidence.
- Do not silently mutate production schemas or production data.
- Do not mark an item VERIFIED unless all roadmap acceptance criteria and the required operational evidence are met.

Use the roadmap at `docs/roadmap/90-percent-completion-plan.md` as the canonical scope and status register.

## 2. Workspace and tool arrangement

### Workspace used

The implementation workspace was a Vercel remote sandbox:

- Repository checkout: `/vercel/RuntimeOS`
- Runtime: Node.js 22
- Package manager: repository-pinned pnpm (Corepack; pnpm 9.15.9)
- GitHub repository: `SaurabhT2/RuntimeOS`
- GitHub operations: repository content, PR and Actions APIs through the connected GitHub integration.
- Sandbox identifier used in this work: `sbx_47dkx3l0t28LrrXhswwrUmskOSCy`
- Team identifier: `team_tnJzQCl7MqB11WKt1vWgnLEt`

The sandbox had Node and pnpm but did not have Docker or a local PostgreSQL/psql installation. Therefore, do not describe the integration test as having run against a local database. The authoritative live PostgreSQL test ran in GitHub Actions using its disposable PostgreSQL 16 service.


### pnpm workspace arrangement

The repository remains a single pnpm monorepo; do not create a nested workspace inside `apps/gateway-server`.

- Keep workspace membership in the repository-root `pnpm-workspace.yaml` and package-manager version in the root `package.json`/Corepack configuration.
- Declare the gateway's internal model-registry dependency in `apps/gateway-server/package.json` as `"@ai-gateway/model-registry": "workspace:^"`. This makes pnpm link the checked-out workspace package rather than resolving a registry copy.
- Declare third-party runtime and type packages in the correct dependency sections (`pg` under dependencies, `@types/pg` under devDependencies).
- Regenerate and commit the root `pnpm-lock.yaml` with the pinned pnpm version. CI uses frozen-lockfile installation to detect manifest/lock drift.
- Keep gateway scripts in the gateway package manifest, but invoke them from the repository root with `pnpm --filter @ai-gateway/gateway-server <script>`.
- Turbo runs workspace tasks. When an integration test needs an environment variable, declare it in that task's `env` list in root `turbo.json`; otherwise Turbo may omit it from the task environment even when the GitHub job defines it. For R-01, `DATABASE_URL` was added to `test:coverage.env`.
- Do not copy package source into the gateway or add path aliases to bypass pnpm workspace dependency declarations. Preserve the dependency graph and let the existing boundary check validate it.

### Initial workspace procedure

1. Open the existing repository checkout; do not create a second repository copy unless necessary.
2. Confirm the checkout, branch, clean/dirty state and commit before changing files.
3. Read the R-01 acceptance criterion and the current R-01 register row in the roadmap.
4. Inspect the existing model-registry package before implementing a replacement:
   - `packages/model-registry/src/registry.ts`
   - `packages/model-registry/src/store/postgres-model-store.ts`
   - `packages/model-registry/migrations/001_model_registry.sql`
   - package exports and existing store tests.
5. Inspect gateway startup and lifecycle:
   - `apps/gateway-server/src/index.ts`
   - `apps/gateway-server/src/server-config.ts`
   - `apps/gateway-server/src/lifecycle.ts`
   - gateway package scripts and dependencies.
6. Inspect root package scripts, pnpm lockfile, `turbo.json`, `.github/workflows/ci.yml` and Vitest coverage configuration before adding dependencies or CI steps.
7. Preserve the existing adapter and public contract. Add the production driver and composition wiring around it rather than reimplementing the store.

**Important branch-policy note:** The R-01 changes were delivered through PR #11 from `feat/r01-postgres-composition`, then squash-merged to `main`. The roadmap's stated branch policy currently says `main` only. This PR workflow is the historical path used for this increment, not permission to ignore the current repository branch policy on future work. Follow the policy in the roadmap unless the user explicitly changes it.

## 3. Implementation sequence

### Step A — expose store injection at the runtime composition seam

The model-registry package already exported `PostgresModelStore`, and `DefaultModelRegistry` accepted a `ModelStore`. The runtime bootstrap did not expose that dependency.

- Add optional `modelStore?: ModelStore` to `BootstrapOverrides` in `packages/gateway-runtime/src/bootstrap.ts`.
- Pass the injected store to `DefaultModelRegistry`.
- Preserve the in-memory default for non-production/test use; do not silently change all consumers.
- Add a bootstrap test that injects an `InMemoryModelStore`, confirms the registry reads from it, and proves a write through the registry reaches the injected store.

This seam lets the gateway select durable storage without making the runtime package own database connection creation.

### Step B — add PostgreSQL at the gateway hosting boundary

In `apps/gateway-server`:

- Add `pg` as a runtime dependency and `@types/pg` as a development dependency.
- Add the workspace dependency on `@ai-gateway/model-registry`.
- Regenerate the pnpm lockfile using the repository's pinned pnpm version. Do not hand-edit package resolution entries.
- Add explicit configuration for model-registry storage selection and PostgreSQL pool sizing.
- In production, default to PostgreSQL and fail startup if `DATABASE_URL` is missing or memory storage is selected.
- Construct a PostgreSQL pool only when PostgreSQL storage is configured.
- Check database connectivity and confirm that the expected model-registry table exists before serving requests.
- Adapt the pool's parameterized `query` operation to the existing `PostgreSqlExecutor` contract and construct `PostgresModelStore`.
- Pass the store to `bootstrapRuntime` through the injection seam from Step A.

Do not put database-specific code into the generic model-registry package's domain contract.

### Step C — make migration execution explicit

Add the gateway migration command:

```sh
pnpm --filter @ai-gateway/gateway-server migrate:model-registry
```

The migration CLI reads the checked-in SQL migration, uses a migration ledger to avoid reapplying it, runs the migration transactionally and closes its pool. Normal HTTP server startup only checks that the schema is ready; it does not create or alter tables.

This separation is intentional: schema changes are a controlled deployment operation, not an incidental side effect of starting another application instance.

### Step D — close database resources safely

- Register the PostgreSQL pool as a server-owned resource.
- Stop accepting/drain HTTP work before closing the pool.
- Close the pool during startup-failure cleanup as well as normal shutdown.
- Keep the shutdown deadline/force-exit protection active while resource cleanup runs; a stalled pool close must not leave the process hanging indefinitely.
- Test the resource-cleanup failure path and ensure it produces a non-zero exit outcome.

### Step E — prove restart persistence, not just adapter behaviour

Add `apps/gateway-server/test/postgres-model-registry.integration.test.ts`.

The test uses a real PostgreSQL connection from `DATABASE_URL` and starts two independent Node child processes:

1. Writer process imports `pg` and `PostgresModelStore`, inserts/upserts a uniquely identified model descriptor, then exits.
2. Reader process opens a new database connection and reads the same provider/model key.
3. The test compares the persisted descriptor and cleans up the unique test record.

A single process reading its own in-memory state is not restart evidence. Separate processes and separate database connections are the important acceptance boundary.

## 4. CI arrangement and the failures corrected

The CI workflow provisions a disposable PostgreSQL 16 service with a test-only database/user/password. The service is scoped to the CI job; no production database was used.

The CI sequence is:

1. Checkout and set up Node/Corepack/pnpm.
2. Install with the frozen lockfile.
3. Run Prettier format check.
4. Build the workspace.
5. Run the explicit model-registry migration against the PostgreSQL service.
6. Run dependency-boundary checks.
7. Run lint.
8. Run typecheck.
9. Run the full workspace test suite with coverage.
10. Upload coverage reports.

Two important integration pitfalls were found and corrected:

### Turbo environment forwarding

The first integration attempt did not execute the test because Turbo did not forward `DATABASE_URL` to the test task. The test's `describe.skipIf(!process.env.DATABASE_URL)` guard therefore skipped it, which could have been mistaken for a pass.

Fix: declare `DATABASE_URL` in the `test:coverage` task's `env` list in `turbo.json`. After this change, inspect the Vitest output and confirm that the PostgreSQL integration test reports an executed passing test, not a skipped suite.

### Coverage accounting for the migration CLI

Adding a side-effectful migration CLI entrypoint to the gateway source tree caused it to be counted as an untested application module, reducing aggregate coverage even though CI exercised it directly against PostgreSQL.

Fix: exclude `src/migrate-model-registry.ts` from the gateway unit-coverage instrumented source set in `apps/gateway-server/vitest.config.ts`. The migration remains covered by its direct CI execution. Do not use exclusions to hide untested business logic; this exclusion is only for the standalone operational entrypoint that is executed through its real database path.

### Formatting and lockfile discipline

The first PR CI run caught a Prettier failure in the migration CLI. Run the repository formatter in the actual workspace and re-run the check; do not manually approximate Prettier output. Always retain the frozen-lockfile install gate so a dependency manifest/lockfile mismatch fails before later checks.

## 5. Evidence collected and merge procedure

### Final validation evidence

The authoritative successful Actions run is:

- Run ID: `52915843047`
- Workflow run number: `294`
- URL: https://github.com/SaurabhT2/RuntimeOS/actions/runs/52915843047
- Job: `Lint, typecheck, test, build`
- Result: completed / success.

The job's recorded successful steps included install, format check, build, explicit PostgreSQL migration, dependency-boundary check, lint, typecheck, test with coverage and coverage artifact upload. The PostgreSQL 16 integration test executed and passed; the test was not skipped. The CI run ID is the stable reference; do not confuse it with the workflow run number.

### PR procedure used

1. Create/update PR #11 with a concise scope summary and exact validation evidence.
2. Check that the PR base is `main`, the expected head SHA is the tested SHA, the PR is mergeable and the latest required CI run is green.
3. Inspect job-level steps, not only the PR badge or top-level run conclusion.
4. Merge with squash, using an expected head SHA so a moving PR cannot be merged unintentionally.
5. Verify the PR reports `merged=true` and record the returned merge commit SHA.
6. Fetch the roadmap from the new main head, update the R-01 register and append a dated evidence entry.
7. Commit the process note to main only after the implementation PR is merged.
8. Verify the resulting main commits and, where possible, the push-triggered main CI run. Do not treat a cancelled push run as a pass; cite the successful PR CI evidence separately.

### Actual merge result

- PR: https://github.com/SaurabhT2/RuntimeOS/pull/11
- Tested head: `2667b563ba1c3a75e6a07ef3f9c199d8d9fa9cf3`
- Merge commit: `d36dfadd4e53ba994215d376eb2f124f30e7da77`
- Merge method: squash
- GitHub result: `merged=true`.

## 6. R-01 status and remaining caveat

The roadmap now records R-01 as:

- Status: `IMPLEMENTED_UNVERIFIED`
- Implementation: 100%
- Validation: 75%

The implementation acceptance criterion is met by the gateway wiring, explicit migration path, provider/model-key persistence and separate-process restart test. Validation is not 100% because the evidence is from a disposable PostgreSQL 16 CI environment, not the production deployment profile.

**Schema qualification remains open:** the model-registry migration and migration ledger currently use unqualified table names rather than explicitly creating/using the `runtimeos` schema and dedicated database-role grants. Keep this visible. Before using a shared database, make the migration, store queries, startup readiness check and ledger consistently schema-qualified, define least-privilege roles, and test the migration from a clean database. Do not mark R-01 VERIFIED until the required deployment acceptance evidence is established.

## 7. Reuse checklist for future roadmap items

- [ ] Read the exact roadmap acceptance criterion before coding.
- [ ] Inspect current implementation, package exports, composition root and lifecycle before adding a parallel implementation.
- [ ] Identify the correct ownership boundary; keep infrastructure wiring at the hosting/composition layer.
- [ ] Make production defaults fail closed where the architecture decision requires durable services.
- [ ] Keep migrations explicit, repeatable and testable; do not auto-mutate schema on normal startup.
- [ ] Add tests at the actual acceptance boundary (database, process, tenant, provider or deployment), not only mocks.
- [ ] Check that CI actually executed the test; investigate skips and environment forwarding.
- [ ] Run frozen install, formatting, build, dependency boundaries, lint, typecheck and full tests/coverage.
- [ ] Inspect detailed Actions job steps/logs and record run ID, tested SHA and result.
- [ ] Merge only the exact tested head; record merge commit.
- [ ] Update the canonical roadmap with status, implementation/validation percentages, evidence and remaining gaps.
- [ ] Never claim production verification from disposable CI evidence.


## 12. Git publication recovery when a hosted workspace cannot push

**Observed during R-02 and reusable for R-03 onward (2026-12-31).**

A hosted Vercel workspace may be able to fetch from GitHub while lacking an HTTPS credential helper or interactive TTY for `git push`. The characteristic error is:

```text
fatal: could not read Username for 'https://github.com': No such device or address
```

Do not repeatedly retry the push, paste a personal access token into the workspace, or create a substitute feature branch to work around the missing credential. Keep the verified commit on the existing required branch and use the local-authenticated-push recovery that worked for R-02:

1. In the hosted workspace, confirm the exact commit and branch, ensure the worktree is clean, and verify the commit contains the complete implementation and evidence.
2. Export the required ref to a Git bundle, for example:
   ```bash
   git bundle create /tmp/runtimeos-rNN.bundle main
   git bundle verify /tmp/runtimeos-rNN.bundle
   ```
   Use the exact branch/ref being published. For a single commit, include its parent history as required for the receiving clone to fast-forward.
3. Transfer the bundle to the developer's trusted local workstation using the approved workspace/file-transfer path. Do not transmit credentials with it.
4. On the local workstation, where the GitHub CLI/credential helper is already authenticated, fetch the bundle ref into the matching local branch:
   ```bash
   git fetch /path/to/runtimeos-rNN.bundle main:refs/heads/main
   git fetch origin main
   git log --oneline --decorate -5 main
   git push origin main
   ```
   For a non-main ref, substitute that exact ref on both fetch commands and push. Do not force-push. If the remote advanced, reconcile the new remote head first and rerun validation.
5. Verify the published SHA on GitHub and check the Actions run for that exact SHA. A local commit or successful bundle export is not publication evidence.

R-02's successful workaround used this same pattern with its feature ref: `git fetch <bundle-path> feature/...:feature/...`, followed by `git push origin feature/...`. R-03 and later work must preserve the applicable branch policy (for R-03, direct `main`; no feature branch). The bundle is only a transport for Git objects; the authenticated local push is what publishes them.

**Security:** Prefer an existing local credential helper or GitHub CLI session. If a short-lived repo-scoped token is genuinely unavoidable, use it only through the approved credential mechanism, never paste it into chat or commit it, and revoke it after use.

## Cross-window handoff pointer

For the autonomous execution contract, persistent workspace bootstrap, evidence/status rules and consolidated R-01/R-02/R-03 position, follow docs/engineering/AUTONOMOUS-ROADMAP-WORK-HANDOFF.md. The R-01 validation caveats in this note remain open until the required schema-qualification and production-deployment evidence is actually collected.
