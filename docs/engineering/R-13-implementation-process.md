# RuntimeOS R-13 implementation process: explicit model selection

**Date:** 2027-01-01  
**Repository:** `SaurabhT2/RuntimeOS`  
**Architecture authority:** ADR-0036, section 6 (resolution of ADR-0032)

## Contract

- Preserves automatic task/capability routing when `selection` is omitted or explicitly `{ mode: "automatic" }`.
- Supports provider-only hard pins, provider + exact model pins, and provider + approved provider-scoped model aliases.
- Requires `providerId` for both model IDs and aliases. `modelId` and `modelAlias` are mutually exclusive.
- Model aliases resolve only within the named provider. Unknown or ambiguous aliases are rejected.
- Response metadata distinguishes requested model IDs from requested aliases and records the selected provider/model plus a stable decision reason.

## Policy enforcement

- A pin restricts the candidate set before scoring; it is never treated as a soft preference.
- Registry approval and availability are mandatory. Disabled, unknown, ambiguous or unavailable model selections fail with non-retryable `MODEL_SELECTION_REJECTED`; the engine does not silently route elsewhere.
- Task capabilities, context limits, streaming/structured-output needs and request cost constraints remain enforced after the pin.
- An unhealthy pinned provider is rejected before provider invocation.
- Provider-only pins may fall back only to another eligible model at the same provider. A provider + model/alias pin has no cross-model or cross-provider fallback; normal retry policy may retry that exact model.
- Execution still passes through the existing authenticated inference authorization, credential ownership/resolution, budget governance, rate limiting and provider adapter path. The selection field grants no authority and does not bypass those controls.
- Streaming and pipeline execution use the same Policy Engine selection path as ordinary execution.
- Strategy Layer cache hits are bypassed for pinned requests so a cached response from another model cannot silently satisfy a hard pin.

## Validation

- Core contracts: **80 tests passed**.
- Policy engine: **94 tests passed**, including provider-only pin, exact model pin, alias resolution, disabled/unknown/incompatible selection, unhealthy provider rejection, same-provider fallback and no fallback for a model pin.
- Orchestrator: **62 tests passed**, including selected-model response metadata.
- Package builds and typechecks passed for core-contracts, model-registry, policy-engine and orchestrator.
- Full repository validation passed: format check, dependency graph (**470 modules / 942 dependencies, zero violations**), build, lint, typecheck and full test coverage.
- The reliability package's pre-existing Redis health-monitor coverage gap was closed with deterministic mock-Redis tests; its suite now passes **48 tests, 2 integration tests skipped**, at **97.28% statements / 90.9% functions**.
- No live Ollama daemon/model deployment is claimed.

## Completion boundary

R-13 repository-level selection and execution semantics are implemented. A Qwen catalogue entry remains disabled until an operator verifies the installed Ollama tag and local capacity, then explicitly enables it. No model pin can override that availability decision.
