# GitHub publication recovery for hosted RuntimeOS workspaces

**Purpose:** publish a fully validated RuntimeOS change when a hosted Vercel workspace cannot push directly to GitHub.

## Preferred route: authenticated local Git bundle

Use the established procedure in R-01 implementation process, section 12.

1. Finish implementation and all local validation in the hosted workspace.
2. Confirm the intended branch, parent SHA, clean worktree, and exact tested commit.
3. Create and verify a Git bundle containing the required ref and history:
   ```sh
   git bundle create /tmp/runtimeos-release.bundle main
   git bundle verify /tmp/runtimeos-release.bundle
   ```
4. Transfer the bundle through the approved file-transfer route to the authenticated developer workstation.
5. Fetch the bundle into the matching local branch and push normally:
   ```sh
   git fetch /path/to/runtimeos-release.bundle main:refs/heads/main
   git fetch origin main
   git log --oneline --decorate -5 main
   git push origin main
   ```
6. Do not force-push. If the remote head changed, reconcile it and rerun validation.
7. Verify the exact published SHA and its GitHub Actions result.

The bundle carries Git objects, commit metadata, and full file contents. It avoids reconstructing repository files from terminal output.

## Alternative route: GitHub API tree publication with verified patches

Use this only when the authenticated local push route is unavailable and the connected GitHub integration can create blobs, trees, commits, and update refs.

### Why the safeguard is necessary

A Vercel session-file read can return a shortened base64 payload for a large file. The response may still look syntactically valid. Treating it as a complete file can create a truncated Git blob; the lockfile then fails CI even though the source workspace passed its frozen-lockfile check.

Never publish a file read from a hosted workspace unless its full byte/character count and integrity have been verified. In particular, do not assume that a successful file-read call means the complete file was returned.

### Procedure

1. Record the exact GitHub main head SHA and its tree SHA. Confirm the local workspace is based on that commit and the worktree contains only intended changes.
2. Include new files in the diff without staging their content:
   ```sh
   git add -N path/to/new-file ...
   ```
3. Produce a unified patch from the exact base:
   ```sh
   git diff --binary --no-ext-diff --unified=3 > /tmp/runtimeos-release.patch
   wc -m /tmp/runtimeos-release.patch
   sha256sum /tmp/runtimeos-release.patch
   ```
4. Transfer the patch in bounded, explicitly ordered chunks. Keep a sequence number and the expected total character count. If a transport limits each output string, use separate stdout/stderr chunks with unambiguous labels, JSON-escape each chunk, and reassemble in sequence. Use a character count for JavaScript string offsets; use a byte count only when slicing bytes. Reject the transfer if the reconstructed length differs from the source count.
5. Split the patch into per-file unified-diff sections. Fetch each corresponding base file from the recorded GitHub head, apply the patch with context checking, and reject any hunk whose context does not match. For new files, the patch must identify /dev/null as the base.
6. Create a Git blob for each reconstructed complete UTF-8 file. Read every created blob back from GitHub and compare its full content with the reconstructed content. Do not infer correctness from a returned SHA alone.
7. Create one tree using the recorded base tree plus all changed blobs. Create one commit with the recorded head as its sole parent. Update refs/heads/main with a non-force compare-and-swap against the recorded head SHA.
8. Fetch the commit and changed files from GitHub. Verify the tree, file contents, parent, and branch head.
9. Verify GitHub Actions for the exact new commit SHA, including job-level steps. A pending, cancelled, or failed run is not validation evidence.

### Package-manager and CI environment discipline

- Use the repository-pinned package manager (pnpm 9.15.9 for this release).
- Ensure subprocesses spawned by Turbo resolve the same pnpm version. In the Vercel workspace used here, /vercel/.global/pnpm/bin could shadow the pinned /usr/local/bin/pnpm; use:
  ```sh
  PATH=/usr/local/bin:/usr/bin:/bin pnpm --version
  PATH=/usr/local/bin:/usr/bin:/bin pnpm test:coverage
  ```
- Run pnpm install --frozen-lockfile before the release gates. Do not hand-edit the lockfile or regenerate it with a different pnpm major.
- Run format check, build, full coverage tests, lint, typecheck, and dependency-graph CI checks before publication.

## Evidence and failure handling

- A local test pass proves the working tree, not the published GitHub tree.
- A successful blob/tree/commit API response proves object creation, not complete content transfer or CI.
- Verify file contents after publication and require a successful CI run on the exact commit SHA.
- If any transfer count, hunk context, blob read-back, expected parent, or CI check fails, stop. Do not advance the release register. Restore main to the last verified tree only through a reviewed non-force revert commit, then correct the transfer path before retrying.
- Record the exact tested SHA, published SHA, CI run ID, and any deployment-only acceptance boundary in the roadmap.

## R-31/R-32 incident

On 2027-01-02, the first R-31/R-32 publication attempt treated shortened session-file payloads as complete. GitHub Actions caught the resulting pnpm lockfile mismatch. The repository was restored to the last verified source tree before retrying. The recovery used a chunked, length-checked unified patch, context-checked application against GitHub main, complete blob creation, and a single parent-checked tree/commit publication. This document records the reusable safeguards discovered during that recovery.


## Current execution route while Vercel is unavailable (2027-01-02)

Vercel sandbox/workspace execution is unavailable until 2027-02-01. During this window, use the connected GitHub integration to inspect source and create complete Git blobs/trees/commits, then advance `main` with a non-force expected-SHA check. GitHub Actions is the execution environment and must run the repository's real CI commands on the exact published SHA. Inspect job steps and logs for failures, publish corrective commits on the latest main head, and repeat. Do not treat successful Git object publication as validation.

The complete reusable procedure, including baseline inspection, Git object publication, compare-and-swap, Actions polling, recovery and evidence recording, is documented in `docs/engineering/GITHUB-ACTIONS-EXECUTION-WORKFLOW.md`. The R-33 through R-36 scope/evidence handoff is in `docs/engineering/R-33-to-R-36-implementation-process.md`.

On 2027-01-02, commit `72fab12e581b7f0d5d898d38128987caa3a86361` was published from baseline `32ee98dd2e4984d9b3e09ae29b2e761e41603cad` using the expected-SHA update. GitHub Actions run #461 (ID `53292110293`) completed successfully on that exact SHA. This confirms the GitHub-native path works without Vercel. It does not imply Vercel deployment acceptance.
