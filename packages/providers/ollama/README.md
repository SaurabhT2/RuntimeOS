# @ai-gateway/ollama

Ollama adapter for the RuntimeOS `ProviderAdapter` contract. It uses Ollama's native `/api/chat` endpoint for both non-streaming and NDJSON streaming execution, and `/api/tags` for health checks.

## Usage

```ts
import { OllamaAdapter } from "@ai-gateway/ollama";

const adapter = new OllamaAdapter({ baseUrl: process.env.OLLAMA_BASE_URL });
const result = await adapter.invoke(invocation, scopedCredential);
```

Register the adapter through RuntimeOS provider composition and route credentials through the credential resolver. Do not embed local model logic in applications. `modelId` is the Ollama model/tag already selected by RuntimeOS policy. The adapter supports JSON mode, tool declarations, system messages, cancellation via timeout and usage counters returned by Ollama. Default pricing is zero because local inference has no provider invoice; override pricing only when an operator has a defensible internal cost model.

The `ScopedCredential` contract requires a non-empty key even for local Ollama. Deployments without Ollama authentication should configure a non-secret sentinel credential in the normal RuntimeOS credential path; the adapter does not treat an empty key as an authorization bypass.

## Validation

`pnpm --filter @ai-gateway/ollama test`, `lint`, `typecheck`, and `build`. Tests use fixture HTTP responses; no live Ollama daemon or model download is required in CI.
