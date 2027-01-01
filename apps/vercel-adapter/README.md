# @ai-gateway/vercel-adapter

The EM-5.5 Vercel composition root: an additive deployment target for the
AI Gateway, approved (revised) in
`docs/Hosting-architecture/EM-5.5-vercel-deployment-architecture-review.md`.
Same platform packages, same REST contract, same request handling as
`apps/gateway-server` â€” both depend on the same shared composition/HTTP
package, `@ai-gateway/gateway-runtime` (see
[ADR-0012](../../docs/adr/0012-shared-gateway-runtime-package.md)). The
only thing that differs between the two apps is the hosting lifecycle: no
`createServer()`/`.listen()`, no `SIGTERM`/`SIGINT` handling, and a single
Vercel Node.js Function (`api/v1/[...path].ts`) instead of a long-running
process. `apps/gateway-server` is unmodified in behavior and remains the
reference Node/container deployment (`DEPLOYMENT.md`); this app is a
second, independent way to run the same platform.

## Public API

Identical to `apps/gateway-server`'s (`apps/gateway-server/README.md`,
"Public API") â€” same routes, same auth header convention, same request/
response/error shapes, same streaming semantics, because both apps call
the exact same `@ai-gateway/gateway-runtime` functions to produce them.
See that document for the full contract; it is not repeated here.
Deployment-specific operational detail (environment variables, Vercel
project configuration, `maxDuration`/cancellation) is in
[`docs/release/DEPLOYMENT-VERCEL.md`](../../docs/release/DEPLOYMENT-VERCEL.md).

## Why no `index.ts`

`apps/gate¶»§q«^