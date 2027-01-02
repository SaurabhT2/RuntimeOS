# R-26 implementation process: provider cancellation

**Date:** 2027-01-02  
**Repository:** SaurabhT2/RuntimeOS  
**Requirement:** R-26 — Provider cancellation  
**Decision:** ADR-0004 accepted

## Objective

Make caller cancellation reach provider HTTP work rather than only stopping downstream chunk delivery. Preserve timeout semantics and the existing provider-independent adapter boundary.

## Implementation

1. Added createProviderAbortContext in packages/providers/provider-sdk/src/internal/abort-context.ts. It combines an optional caller AbortSignal with the adapter's request timeout, exposes separate cancelled() and timedOut() states, and releases timer/listener resources.
2. Extended the optional third parameter of ProviderAdapter.invoke and ProviderAdapter.invokeStream to accept AbortSignal. Updated the orchestrator's structural ProviderAdapter contract without adding a provider-sdk dependency.
3. Updated Groq, Mistral, NVIDIA NIM and Ollama adapters to pass the combined signal to their HTTP fetch calls. Caller abort maps to CANCELLED; adapter deadline expiry maps to TIMEOUT.
4. Updated DefaultStreamManager to own a controller per active stream, pass its signal to the adapter, abort on cancel(requestId), and abort immediately when the downstream iterator calls return()—including while an upstream next() is pending.
5. Preserved the synthetic terminal finishReason "cancelled" chunk when an explicit stream cancellation interrupts provider work.
6. Accepted ADR-0004 and updated the ADR index and roadmap.

## Files affected

- packages/providers/provider-sdk/src/internal/abort-context.ts
- packages/providers/provider-sdk/src/index.ts
- packages/providers/provider-sdk/src/provider-adapter.ts
- packages/providers/provider-sdk/test/provider-abort-context.test.ts
- packages/orchestrator/src/types.ts
- packages/providers/groq/src/groq-adapter.ts
- packages/providers/groq/test/provider-cancellation.test.ts
- packages/providers/mistral/src/mistral-adapter.ts
- packages/providers/mistral/test/provider-cancellation.test.ts
- packages/providers/nvidia-nim/src/nim-adapter.ts
- packages/providers/nvidia-nim/test/provider-cancellation.test.ts
- packages/providers/ollama/src/ollama-adapter.ts
- packages/providers/ollama/test/provider-cancellation.test.ts
- packages/streaming/src/stream-manager.ts
- packages/streaming/test/stream-manager.test.ts
- docs/adr/0004-provider-adapter-cancellation.md
- docs/adr/README.md
- docs/roadmap/90-percent-completion-plan.md

## Local validation

Executed in the Vercel Node 22 workspace against the checked-out main baseline:

- pnpm install --frozen-lockfile — passed.
- pnpm build — passed.
- Typecheck for provider-sdk, orchestrator, streaming, Groq, Mistral, NVIDIA NIM and Ollama — passed.
- Provider SDK tests — 51 passed, 3 skipped.
- Streaming tests — 22 passed.
- Groq tests — 68 passed, 3 skipped.
- Mistral tests — 68 passed, 3 skipped.
- NVIDIA NIM tests — 54 passed, 3 skipped.
- Ollama tests — 17 passed, 3 skipped.
- git diff --check — passed.

All cancellation tests use injected fetch implementations and deterministic signals; no real provider credentials or paid API calls are required.

## Verification limits

The tests prove that caller cancellation reaches the injected HTTP transport and that the transport abort is observed. They do not prove that a provider has stopped server-side computation after a client disconnect. The optional signal is available to direct adapter consumers; adding end-to-end request-signal plumbing to every gateway transport is a separate integration concern.

## Publication and hosted verification

- Main commit: 419b9b915ab84a1a003103160746f27083d06a7a
- GitHub Actions CI run 53224949555: success.
- Hosted gates passed: format, build, migrations, dependency graph, lint,
  typecheck, full coverage tests, live Vault Transit integration, and coverage
  upload.
- Vercel automatic redeployment checks later reported a build-rate-limit
  failure. No manual production deployment was initiated; this is separate
  from the successful GitHub Actions verification.
