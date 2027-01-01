# @ai-gateway/mistral

**Status:** implemented (R-17). ProviderAdapter for Mistral's native Chat Completions API at /v1/chat/completions.

## Public API

- MistralAdapter implements invoke, invokeStream, healthCheck and estimateCost.
- The default base URL is https://api.mistral.ai/v1. The fetch implementation, capabilities, optional rate limiter, pricing and streaming usage option can be configured.
- TokenBucketRateLimiter provides optional independent request and token buckets. Limits are operator-configured because Mistral limits vary by account and model.
- The translation layer maps RuntimeOS normalized requests and responses to Mistral Chat Completions.
- HTTP failures are normalized to GatewayError codes; SSE frames are parsed incrementally.

## Design and operational notes

1. Model IDs are passed through unchanged. Model selection and aliases belong to Model Registry, not the adapter.
2. The seeded mistral-small-latest entry is a documented model ID and is disabled until an operator provisions a Mistral credential and verifies access.
3. The default base URL and endpoints follow Mistral's native API documentation: https://docs.mistral.ai/api/endpoint/chat
4. Default cost estimation uses Mistral Small 4's published standard pricing: USD 0.00015 input and USD 0.0006 output per 1K tokens. Override pricing when using another model or account tier. Token estimates remain heuristic, not billing-accurate.
5. Latency and throughput values in the model seed are planning estimates, not measured benchmarks or live health evidence.
6. healthCheck calls GET /models and does not consume a completion request.

## Testing

Fixture-scripted fetch implementations keep CI offline. Tests cover request/response translation, authentication, HTTP errors, timeout and abort behavior, streaming, malformed/truncated frames, health checks, cost estimates and optional rate limiting. The shared ProviderAdapter conformance suite also runs against this adapter.

## Dependencies

- @ai-gateway/core-contracts
- @ai-gateway/provider-sdk
