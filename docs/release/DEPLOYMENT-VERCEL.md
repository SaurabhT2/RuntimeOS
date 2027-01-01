# Deployment Guide â€” AI Gateway on Vercel (`apps/vercel-adapter`)

This document covers how to deploy `apps/vercel-adapter`, the additive
Vercel composition root introduced in EM-5.5
(`docs/Hosting-architecture/EM-5.5-vercel-deployment-architecture-review.md`,
approved). It is a sibling to [`DEPLOYMENT.md`](DEPLOYMENT.md), not a
replacement for it: `apps/gateway-server` remains the reference Node/
container deployment, completely unmodified by this milestone, and
everything in `DEPLOYMENT.md` still applies to it unchanged. Read
[`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md) Â§1 first â€” every limitation
documented there for a single Node process applies here too, plus the
Vercel-specific consequences noted below.

For what's identical vs. different between the two deployment targets, and
why, see `apps/vercel-adapter/README.md`.

## Prerequisites

Same as [`DEPLOYMENT.md`](DEPLOYMENT.md)'s prerequisites (Node â‰¥ 20, pnpm
via Corepack, provider credentials), plus:

- A Vercel account/project with **Root Directory** set to
  `apps/vercel-adapter`.
- The Node.js runtime (this app uses `node:http`, `node:crypto`, and
  streaming responses â€” not the Edge runtime).

## Vercel project setup

1. Create a new Vercel Project from this repository.
2. Set **Root Directory** to `apps/vercel-adapter`.
3. `apps/vercel-adapter/vercel.json` (versioned, not dashboard-only)
   already specifies the Install/Build Commands needed for a pnpm
   monorepo where a workspace member depends on ot¶»§q«^