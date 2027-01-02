# RuntimeOS autonomous implementation and GitHub Actions execution

**Effective date:** 2027-01-02  
**Repository:** `SaurabhT2/RuntimeOS`  
**Branch policy:** publish directly to `main` using a non-force expected-SHA update.  
**Hosting constraint:** Vercel workspace/sandbox execution is unavailable until **2027-02-01**. Treat this as an environment constraint, not a blocker to implementation, repository publication, or CI validation.

## 1. Current execution model

Until Vercel access returns on 2027-02-01, future agents must use the connected GitHub integration for repository inspection and publication, and GitHub Actions as the execution environment.

This is a complete implementation-and-validation path for repository changes:

- **Source inspection:** read the live GitHub tree and fetch exact files from the current `main` SHA.
- **Implementation:** create complete Git blobs from authored source content; create one tree based on the verified current tree; create a commit with the verified current HEAD as its parent.
- **Safe publication:** advance `refs/heads/main` with `force=false` and `expected_sha=<recorded-head>`. Never force-push or silently overwrite concurrent work.
- **Real validation:** GitHub Actions checks out the published commit and executes the repository's own workflow commands, including frozen-lockfile install, formatting, build, migrations, dependency graph, lint, typecheck and full coverage tests.
- **Failure recovery:** inspect workflow job status, step conclusions and logs. Fix the source, publish a follow-up commit using a fresh expected-SHA check, and wait for a successful run on that exact commit.

A successful GitHub API blob/tree/commit response is publication evidence only. It is not test evidence. A green Actions run on the exact published SHA is the required CI evidence.

## 2. Required operating sequence

### A. Establish the baseline

1. Read the repository's canonical roadmap and the latest relevant implementation-process document.
2. Fetch `refs/heads/main` and record its exact commit SHA and tree SHA.
3. Fetch the recursive Git tree at that SHA. Confirm the actual source, test, package and workflow paths; do not infer paths from old notes.
4. Fetch all relevant implementation, tests, package manifests, workspace configuration, CI workflow and ADRs from the same SHA.
5. Identify what is already implemented, what is wired into the real composition root, what tests exist, and what acceptance criteria remain unproven.
6. Preserve the main-only branch policy. Do not create feature branches, temporary branches or pull requests unless the user explicitly changes that policy.

### B. Implement against the verified source

1. Make the smallest coherent change that satisfies a stated acceptance criterion.
2. Preserve existing public contracts and architecture boundaries. Do not duplicate policy, provider, authentication, budget or retry logic in a new orchestration layer.
3. Add or update tests that exercise the actual runtime/composition path, not just helper functions.
4. Add operational documentation and explicit deployment-only limitations.
5. Do not mark a release complete merely because an interface, package, ADR or test file exists.

### C. Publish through Git objects

Use the connected GitHub integration's Git Data operations:

1. Create a blob for each complete changed/new file.
2. Read back each blob and verify its complete content, including expected character/byte count where available. Do not trust a truncated transfer.
3. Create a tree using the exact base tree SHA recorded in Step A, with only intended changed paths.
4. Create a commit whose sole parent is the recorded `main` SHA.
5. Update `main` with `force=false` and `expected_sha` set to the recorded SHA.
6. If the compare-and-swap fails, re-fetch main and reconcile. Never retry against a stale parent.
7. Fetch the new branch head, commit metadata, tree and changed files. Verify parent, paths and complete content.

### D. Validate in GitHub Actions

1. Query workflow runs for the exact published commit SHA and `push` event.
2. If the run is queued or in progress, wait and poll; do not claim validation yet.
3. Fetch the run's jobs. Require every required job and step to complete successfully.
4. On failure, inspect job steps and logs to find the first failing command and root cause.
5. Make a corrective commit on top of the latest main SHA, publish with another expected-SHA check, and repeat the full validation cycle.
6. Record the final commit SHA, run ID/number, conclusion and relevant step results.
7. Verify the run's `head_sha` exactly equals the commit being reported.

### E. Release closure

A release is **implemented** only when its acceptance criteria are represented by working source in the real application path. It is **CI-validated** only when the exact commit passes the repository workflow. It is **deployment-accepted** only when the target deployment profile has been exercised and its operational checks pass. Keep these statuses separate.

## 3. Recovery rules

- **Stale expected SHA:** fetch current main, inspect intervening commits, rebase the intended change logically by creating a new commit on the new parent, and retry the compare-and-swap.
- **CI format/lint/typecheck/test failure:** inspect the failing step and logs, fix the actual source, then publish and rerun.
- **Lockfile mismatch:** use the package manager version pinned by the repository and regenerate the lockfile through that package manager. Never hand-edit it or use a different major.
- **Missing CI run:** query Actions again for the exact SHA and push event. Do not infer that the run was triggered from publication success.
- **Green CI but missing acceptance evidence:** add integration tests or an explicit deployment smoke test. Green generic CI is not a substitute for a release-specific test.
- **Incomplete file transfer:** stop before publication. Re-fetch the exact base file and recreate the complete content; verify blob read-back.
- **Deployment unavailable:** document the unexecuted deployment acceptance explicitly. Do not invent a successful deployment or use a sandbox limitation as a reason to stop source implementation and CI.

## 4. Vercel availability window

Vercel sandbox/workspace execution is unavailable through **2027-01-31**. The expected return date is **2027-02-01**.

Until then:

- Do not wait for Vercel to edit source, run tests, create commits or publish changes.
- Use GitHub repository APIs for exact source inspection and Git object publication.
- Use GitHub Actions for actual build, lint, typecheck, test, migration and integration-test execution.
- Use the Actions runner as the source of truth for command execution, not a successful upload response.
- Do not claim Vercel deployment validation. If an acceptance criterion specifically requires a Vercel deployment, leave that criterion deployment-pending and revisit it on/after 2027-02-01.
- Do not assume the Vercel platform itself is permanently removed; this is a time-bounded access constraint supplied by the project owner.

## 5. Proven example: 2027-01-02

The following sequence was successfully used for RuntimeOS:

- Starting `main`: `32ee98dd2e4984d9b3e09ae29b2e761e41603cad`.
- Created Git blobs for gateway dispatch/readiness and OpenAPI changes.
- Created a tree based on the live main tree and a commit with the recorded main SHA as parent.
- Advanced main using `force=false` and `expected_sha=32ee98dd2e4984d9b3e09ae29b2e761e41603cad`.
- Published commit: `72fab12e581b7f0d5d898d38128987caa3a86361`.
- GitHub Actions run #461 / ID `53292110293` executed against that exact SHA and completed successfully. The runner reported successful checkout, Node setup, frozen-lockfile install, format check, build, migrations, dependency graph, lint, typecheck, full coverage tests, live Vault Transit integration and coverage upload.

This establishes the working alternative to the Vercel sandbox for source implementation, publication and CI validation.

## 6. Required release record

For each release, record:

| Field          | Required evidence                                                            |
| -------------- | ---------------------------------------------------------------------------- |
| Scope          | Roadmap ID and acceptance criteria                                           |
| Baseline       | Starting main SHA and tree SHA                                               |
| Implementation | Changed paths and concise behaviour summary                                  |
| Publication    | Commit SHA, parent SHA and expected-SHA result                               |
| CI             | Workflow run ID/number, exact head SHA, conclusion                           |
| Test evidence  | Required job/step results and relevant integration evidence                  |
| Deployment     | Target and smoke-test result, or explicit pending reason                     |
| Status         | Not started / in progress / implemented / CI validated / deployment accepted |

No future agent should rely on a previous chat's narrative where the live repository and Actions evidence can be inspected directly.
