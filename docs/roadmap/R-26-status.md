# R-26 — Provider cancellation

**Status:** Implementation and local validation complete; hosted publication evidence pending.  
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

Hosted CI run and final main commit SHA are to be added after publication.
