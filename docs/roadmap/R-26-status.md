# R-26 — Provider cancellation

**Status:** VERIFIED — published to GitHub main and hosted CI passed.

**Implementation commit:** 419b9b915ab84a1a003103160746f27083d06a7a  
**GitHub Actions:** [CI run 53224949555 — success](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53224949555)  
**ADR:** ADR-0004 — Provider adapter cancellation

## Acceptance evidence

- Optional AbortSignal reaches non-streaming and streaming provider adapter fetches.
- Groq, Mistral, NVIDIA NIM and Ollama each have injected-fetch cancellation tests for both invocation modes.
- StreamManager explicit cancellation aborts the provider request and emits a cancelled terminal chunk.
- Downstream iterator return() aborts an in-flight upstream read.
- Caller cancellation and request timeout map to distinct CANCELLED and TIMEOUT outcomes.

## Local validation

| Scope                 |               Result |
| --------------------- | -------------------: |
| Provider SDK          | 51 passed, 3 skipped |
| Streaming             |            22 passed |
| Groq                  | 68 passed, 3 skipped |
| Mistral               | 68 passed, 3 skipped |
| NVIDIA NIM            | 54 passed, 3 skipped |
| Ollama                | 17 passed, 3 skipped |
| Workspace build       |               Passed |
| Targeted typechecks   |               Passed |
| Diff whitespace check |               Passed |

Tests use injected fetch implementations and do not call live provider APIs. They validate client-side transport cancellation, not remote provider compute termination.

## Hosted verification

The main-branch CI run passed all gates: format check, build, database migrations,
Vault Transit service setup, dependency graph check, lint, typecheck, full tests
with coverage, live Vault Transit integration, and coverage upload.

Vercel's automatic deployment checks reported a separate build-rate-limit
failure for subsequent main-branch redeployments. No manual production deploy
was initiated; this does not change the successful GitHub Actions result.
