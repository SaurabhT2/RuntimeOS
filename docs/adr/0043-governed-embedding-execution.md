# ADR-0043: Governed embedding execution

- Status: Accepted
- Date: 2027-01-03
- Scope: RuntimeOS R-40

## Context

Generation execution is not an embedding API. Reusing chat generation for
vectors would be semantically incorrect and would not preserve vector-index
dimension guarantees. Embeddings require a distinct provider capability and a
separately governed HTTP operation.

## Decision

1. Embedding providers implement the independent
   `EmbeddingProviderAdapter.embed` contract. They return finite vectors and
   an explicit common dimension; chat emulation is prohibited.
2. RuntimeOS exposes `POST /v1/embeddings`. Callers supply input and tenant
   assertion only. Provider/model selection comes from server-side,
   tenant-scoped `embeddingRoutes`.
3. The endpoint uses existing API-key authentication, authenticated tenant
   binding, inference and credential-resolution authorization, and tenant
   rate limiting. It does not cache vectors or accept caller-selected model
   or provider values.
4. Managed providers use the existing credential resolver. Credential-free
   execution is allowed only for an explicitly configured local Ollama route.
5. RuntimeOS validates batch count, finite numeric values, consistent
   dimensions and optional configured `expectedDimensions`. A mismatch fails
   closed; it never silently truncates or changes dimensions.
6. Ollama uses its native `/api/embed` endpoint. The Python SDK exposes
   `RuntimeOSClient.embed` without implementing provider policy.

## Consequences

Model/provider changes remain operator-controlled. Existing vector indexes
are protected when `expectedDimensions` is configured. Switching embedding
models still requires an application-managed re-embedding migration; RuntimeOS
does not rewrite application vector stores. Ollama registration is opt-in via
`enableOllamaEmbeddings` and the operator-configured `ollamaBaseUrl`.

## Request

```json
{
  "input": ["first text", "second text"],
  "tenant": { "organizationId": "org-1", "workspaceId": "ws-1" }
}
```

The response includes the server-selected model/provider, vector dimension,
and ordered embedding data. Errors use the existing GatewayError envelope.
