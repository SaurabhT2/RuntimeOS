# Deployment Guide — AI Gateway (through v1.2)

This document covers how to run `apps/gateway-server`, the platform's
Node/container composition root, in a real environment, current through
the v1.2 release (EM-0 – EM-11). For what the deployed process can and
cannot do at scale, see [`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md) §1
(Deployment and scaling) first — the platform still targets a
**single-instance deployment**; this has not changed since v1.0. For the
Vercel-hosted alternative composition root, see
`apps/vercel-adapter/README.md` and
[`DEPLOYMENT-VERCEL.md`](DEPLOYMENT-VERCEL.md).

**What's new to deploy since v1.0:** the Strategy Layer
(`ENABLE_STRATEGY_LAYER`, opt-in, default off — see
["Strategy Layer" below](#strategy-layer-em-8-v11v12)) and
`POST /v1/execute/pipeline` (always available, no flag — see
["Pipeline Orchestration" below](#pipeline-orchestration-em-10-v12)) are
both reachable through `apps/gateway-server`'s normal environment-variable
configuration. **Budget Governance is not** — see
["Budget Governance" below](#budget-governance-em-10-v12) for why and
what to do about it.

## Prerequisites

- **Node.js ≥ 20** (`engines.node` in the root `package.json`).
- **pnpm**, via Corepack (`corepack enable` — the exact version is
  pinned in the root `package.json`'s `packageManager` field).
- Credentials for at least one of the two shipped provider adapters
  (Groq and/or NVIDIA NIM) — the server requires both provider
  platform-key en���q�^