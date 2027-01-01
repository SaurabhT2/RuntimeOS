²×hº×.¶Ø^•«-ãM4¡ý¹×^›Ê×¬99893353c3c306.
- Process note: docs/engineering/R-07-implementation-process.md. R-07 is VERIFIED for repository implementation and CI acceptance. Production still needs deployment-owned Vault configuration. AWS/Azure/GCP KMS adapters are not shipped; the provider-neutral interface is the extension seam.

## R-08 â€” Runtime configuration control (IMPLEMENTED_UNVERIFIED)

The R-08 implementation and operating procedure are recorded in
`docs/engineering/R-08-implementation-process.md`. PostgreSQL-backed versioned
configuration is now wired into both production gateway composition roots;
configuration candidate validation, append-only version/audit history, atomic
activation/rollback, explicit operator commands and fail-closed production
startup are implemented. Local unit/build/lint/typecheck evidence is recorded
in the process note. PostgreSQL service-backed integration and the full CI run
remain the verification gate; do not mark R-08 `VERIFIED` until those tests
execute (not skip) and the workflow passes on the exact published commit.

## R-10 â€” RuntimeOS client SDK (VERIFIED)

- Current baseline: R-09 merge `4ebc4764802d9b953efc1f8fcf711c0a4d31ef90`.
- Implementation: `packages/client-sdk` (`@ai-gateway/client-sdk`), a typed TypeScript Fetch client over `@ai-gateway/core-contracts`.
- Capabilities: static/dynamic bearer auth, canonical execute request, SSE async-iterable streaming, timeout and AbortSignal cancellation, normalized typed errors, request IDs and telemetry lifecycle hooks.
- Documentation/design: ADR-0039 and `docs/engineering/R-10-implementation-process.md`; integration usage in `packages/client-sdk/README.md`.
- Validation: 7/7 focused unit tests passed; package lint, typecheck and build passed. Full GitHub Actions run #382 passed: format, build, database migrations, Vault Transit integration, dependency graph, lint, typecheck, full coverage suite and live R-07 integration.
- Publication: PR #14 squash-merged to `main` as `0c97f72dedf12e3d669c5a770f297842ec56ff30`. Verified merged main contents and successful CI on exact PR head.

## R-11 â€” Ollama provider adapter (IMPLEMENTED; full CI pending)

- Added `packages/providers/ollama` (`@ai-gateway/ollama`) implementing the existing `ProviderAdapter` contract.
- Native Ollama `/api/chat` request/response and NDJSON streaming; `/api/tags` health check; normalized usage, tool calls, finish reason and typed errors; timeout/early-stream cancellation; operator-configurable capabilities and local cost estimates.
- Added ADR-0040 and `docs/engineering/R-11-implementation-process.md`.
- Focused validation: 5 adapter unit tests passed; shared conformance suite 9 passed / 3 intentionally skipped (optional failure-injection hook scenarios); package lint, typecheck and build passed.
- No live Ollama daemon/model or GPU deployment is claimed; fixtures are the CI provider contract test.
- Full workspace CI, merge and main-branch verification are still required before marking R-11 VERIFIED.
