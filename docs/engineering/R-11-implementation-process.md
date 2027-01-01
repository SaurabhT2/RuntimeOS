# R-11 implementation process: Ollama provider adapter

**Date:** 2027-01-01  
**Status:** VERIFIED — full workspace CI run #389 passed on main commit `4578dcc4f6df2124e360b733c974e3db3ee66512`.

## Architecture

- Package: `packages/providers/ollama` (`@ai-gateway/ollama`). Implements the frozen `ProviderAdapter` contract; no application-specific provider logic.
- Uses native `POST /api/chat` for generation/chat and `GET /api/tags` for health. Ollama streaming is NDJSON, not SSE; framing handles arbitrary network chunk boundaries.
- Passes `NormalizedInvocation.modelId` through as the Ollama model/tag. RuntimeOS policy and model registry own model selection; Qwen catalogue entries are R-12.
- Normalizes text, tool calls, finish reason and prompt/evaluation token counts. Translates JSON mode and tool declarations to Ollama `format` and `tools` fields.
- Maps HTTP, transport and timeout failures to `GatewayError`. Uses `AbortController` for deadlines and aborts the stream when a consumer stops early.
- Exposes operator-overridable capabilities and optional token pricing. Default local inference pricing is zero; estimates are heuristic, not metered billing.

## Credentials and security

`ScopedCredential` requires a non-empty key, which the adapter enforces and forwards as bearer auth. For unauthenticated local Ollama, configure a non-secret sentinel through RuntimeOS's normal credential-resolution path; do not add an empty-key bypass. Never log credentials or prompt/response payloads. Keep the base URL operator-configured and subject to RuntimeOS egress policy.

## Tests and validation

Fixture-backed tests cover request translation, normalized response and usage, NDJSON streaming, health, HTTP errors, empty credentials and cost estimation. Shared `runConformanceSuite` runs 9 scenarios; 3 optional failure-injection scenarios are skipped because the real HTTP adapter intentionally has no production behavior-mutation hook. Skips are not counted as passes. Adapter-specific failure cases are tested directly.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @ai-gateway/ollama test
corepack pnpm --filter @ai-gateway/ollama lint
corepack pnpm --filter @ai-gateway/ollama typecheck
corepack pnpm --filter @ai-gateway/ollama build
```

CI fixtures do not claim a live Ollama daemon, model availability, GPU runtime or deployment network has been exercised. The adapter does not install/pull models or configure GPU resources. Health checks API reachability, not that a requested model is installed or warm.

## Completion evidence

- Main commit: `4578dcc4f6df2124e360b733c974e3db3ee66512`.\n- GitHub Actions run #389: https://github.com/SaurabhT2/RuntimeOS/actions/runs/53131024199 — completed successfully on that exact main commit.\n- R-11 implementation: 100%; validation: 100%. No live Ollama/GPU deployment is claimed.
