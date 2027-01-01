# RuntimeOS autonomous roadmap execution handoff

**Updated:** 2026-12-31  
**Repository:** SaurabhT2/RuntimeOS

**Purpose:** Let another ChatGPT or agent window continue roadmap engineering
independently. The next agent should use repository evidence and existing
decisions, not ask the user to restate the strategy or perform routine work.

## 1. Mandatory session bootstrap

1. Resume the persistent Vercel named sandbox
   mcp-desktop-b6be35711450b6d0-s1 in project
   prj_KozDXHZHGz8LhniUClFvG3Fchryf, team
   team_tnJzQCl7MqB11WKt1vWgnLEt. Do not create a replacement unless the
   existing sandbox is genuinely unrecoverable.
2. Work in /vercel/RuntimeOS, repository
   https://github.com/SaurabhT2/RuntimeOS.
3. Before editing, inspect git status --short --branch, git rev-parse HEAD,
   git log -5 --oneline, node --version and pnpm --version.
4. Fetch origin and reconcile divergence deliberately. Inspect uncommitted work
   before resetting or cleaning. Never discard user or prior-agent changes just
   to obtain a clean tree.
5. Follow the repository main-only operating rule. Keep commits atomic and
   reviewable.
6. Read this handoff, the relevant requirement process note,
   docs/roadmap/90-percent-completion-plan.md, current architecture, source,
   tests and recent CI evidence.

The named sandbox is persistent, but sessions can stop or expire. Resume it when
needed. GitHub is the durable source of truth. Publish important work; do not
rely only on a sandbox snapshot.

## 2.¶»§q«^