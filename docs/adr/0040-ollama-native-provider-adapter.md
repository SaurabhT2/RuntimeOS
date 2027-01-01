# ADR-0040: Implement Ollama using its native chat API

**Status:** Accepted  
**Date:** 2027-01-01

## Context

RuntimeOS needs a first-class Ollama adapter without changing the common `ProviderAdapter` contract. Ollama exposes native chat, NDJSON streaming, model-tags health, JSON output and tool declarations. An OpenAI-compatibility layer would hide Ollama-native streaming and usage semantics.

## Decision

Implement `@ai-gateway/ollama` against `POST /api/chat` and `GET /api/tags`. Translate normalized invocations, JSON mode and tool declarations; parse NDJSON incrementally; normalize text/tool deltas, finish reason and token usage; enforce deadlines with `AbortController`; and map provider failures to `GatewayError`.

The adapter does not own model selection, credential resolution, model download or application logic. `modelId` is already provider-specific under the ProviderAdapter contract. Qwen catalogue entries remain R-12.

## Consequences

- Approved local Ollama models can be routed through the same provider contract as hosted adapters.
- Streaming uses NDJSON inside the adapter, not SSE at the provider boundary.
- CI fixtures prove contract behavior, not live Ollama/GPU/model availability.
- Unauthenticated local installs still use a non-empty sentinel through the scoped credential path.
