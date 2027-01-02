# R-39 — Plugin-system integration

**Status:** VERIFIED — implementation published to `main`; exact-SHA CI run #529 passed.

The existing `@ai-gateway/plugin-system` package is wired through the shared
`gateway-runtime` composition root. Both Node and Vercel hosting targets use
this integration. Plugin factories are trusted, statically imported
`PluginSource` callbacks injected by the host; RuntimeOS does not scan
directories or dynamically import arbitrary code.

## Lifecycle and permissions

The runtime constructs one `PluginHost`, discovers and registers configured
sources, reports isolated load failures through telemetry, and notifies
registered plugins about provider adapters. The host exposes registration,
unregistration, state and listing lifecycle operations.

Permissions are explicit per plugin name and default-deny in the runtime:

- `request:transform` permits the request hook.
- `response:transform` permits the response hook.
- `provider:observe` permits provider-registration notifications.

A plugin with no explicit grant or an unknown grant is rejected during
registration. Hook failures are isolated per plugin and emitted as redacted
telemetry events. The execution decorator preserves tenant, workspace,
project, application, user, request and correlation identity; plugins cannot
rewrite the security envelope. Non-streaming execute and pipeline/agent calls
use the decorated orchestrator. Streaming is pass-through because the frozen
plugin contract has no streaming hook.

## Isolation boundary

This is in-process, trusted-code plugin integration—not an OS/process sandbox.
Only host-imported plugin factories may be supplied. Per-plugin hook and load
failures are isolated, grants are least-privilege, and tenant/correlation
identity is immutable across the request hook, including in-place mutation
attempts. Untrusted third-party code requires a separate sandboxing design
and is not claimed as supported.

## Validation record

GitHub Actions [CI run #529](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53337452930)
passed on exact implementation commit
`b9444c74aa2fb09431a61644f6bc95e7eb5f699b`.

- `@ai-gateway/plugin-system`: 48 tests passed across 7 files; 99.44%
  statement/line coverage, 98.78% branch coverage and 100% function coverage.
- `@ai-gateway/gateway-runtime`: 170 tests passed; 94.52% statement/line
  coverage, 89.14% branch coverage and 96.15% function coverage. Three R-39
  integration tests verify request/response decoration, tenant-envelope
  mutation rejection, and shared bootstrap/provider lifecycle wiring.
- Full workflow passed formatting, build, all configured database migrations,
  hardened container build, pinned/non-root checks, production Compose profile,
  startup smoke test, dependency graph, lint, typecheck, test-with-coverage,
  live Vault Transit integration and coverage upload.

This is repository-level acceptance. It does not claim an OS/process sandbox:
plugins are trusted in-process code supplied by host-imported factories.
Streaming hooks remain outside the frozen plugin contract. Production rollout
and deployment-specific plugin grants remain host configuration responsibilities.
