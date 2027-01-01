# @ai-gateway/gateway-runtime

The shared RuntimeOS composition layer: `bootstrap()`, `GatewayApp`, the
router, the three route handlers (`handleExecute`, `handleExecuteStream`,
`handleHealth`), request parsing, validation, and response-shaping. Every
hosting-specific composition root in this repository â€” `apps/
gateway-server` (Node/container) and `apps/vercel-adapter` (Vercel) â€”
depends on this package and calls the same functions; neither defines its
own copy.

This package owns **zero** hosting lifecycle. It never calls
`createServer()`, `.listen()`, registers `SIGTERM`/`SIGINT`, or knows
anything about Vercel Functions. See "What belongs here vs. what stays in
an app" below.

## Public API

- `bootstrap(config: GatewayRuntimeConfig, overrides?): Promise<GatewayApp>`
  â€” constructs the full platform composition (same packages, same wiring
  order, for every consumer).
- `GatewayApp`, `GatewayRuntimeConfig`, `BootstrapOverrides` â€” the types
  around it.
- `Router`, `buildGatewayRouter(app)`, `dispatchGatewayRequest(router, req,
res, path)` â€” the route table and per-request dispatch, method+path
  only, no framework dependency.
- `extractApiKey`, `readJsonBody`, `validateExecuteRequest`, `sendJson`,
  `sendError`, `toErrorResponseBody`, `statusForGatewayError` â€” the HTTP
  plumbing the route handlers are built from; exported individually in
  case a future hosting layer needs to recombine them differently (none do
  today â€” both current apps use `dispatchGatew¶»§q«^