# ADR-0032: Explicit Provider and Model Selection Constraints

**Status:** Accepted — resolved by [ADR-0036](0036-runtimeos-durable-foundations-identity-and-governance.md)
**Date:** 2026-12-14  
**Scope:** Additive execution constraints for provider/model selection while preserving task-oriented routing as the default.

## Context

The frozen v1 `ExecuteRequest` expresses the task, input, optional execution constraints, soft preferences and tenant context. It deliberately does not allow a caller to name a provider or model directly. Routing classifies the task, filters the model registry by required capabilities, scores candidates, applies soft ranking rules and assembles a primary plan with fallbacks.

Existing preferences such as `prioritize: cost | latency | quality` are ranking hints. Preferred-provider routing rules also boost a candidate's score without excluding other candidates. They are not hard pins.

Some consuming applications need reproducible execution against a known provider/model—for example, a controlled evaluation, a provider-specific feature, a model qualification test or a regulated workload. That requirement must be expressible without turning RuntimeOS into a thin provider proxy or allowing callers to bypass policy, capability, budget or credential checks.

## Proposed decision

### 1. Preserve task-based routing as the default

When no provider/model selection constraint is supplied, RuntimeOS continues to classify the task, derive capability requirements, query the model registry, score and rank eligible candidates, and assemble the primary/fallback plan exactly as today.

Do not add raw provider-specific inference parameters to the core request. RuntimeOS remains responsible for normalized invocation construction and provider adapter translation.

### 2. Distinguish a soft preference from a hard requirement

Retain existing soft preferences and policy-level preferred-provider rules as ranking hints.

If explicit selection is approved, add optional, additive constraints with hard semantics:

- `providerId`: restrict eligible candidates to the named registered provider.
- `modelId`: restrict eligible candidates to the named registered model identity.
- When both are supplied, the model must belong to that provider.
- The selection constraint is a hard filter applied before scoring and ranking, not a score bonus.

A provider-only constraint may allow RuntimeOS to choose among that provider's eligible models. A model-only constraint is allowed only if model identity is globally unambiguous in the registry; otherwise require the provider to be supplied as well.

### 3. Authorize and validate every pin

A caller-supplied provider/model identifier is a selector, not authorization. Before execution, RuntimeOS must verify:

- the authenticated principal is permitted to use the provider/model;
- tenant policy and provider/model allowlists permit the selection;
- the provider and model are registered and enabled;
- task capabilities, context limits, streaming and structured-output requirements are satisfied;
- region/residency and other applicable policy constraints are satisfied;
- an eligible credential ownership policy exists under ADR-0031;
- budget and rate constraints remain enforceable.

Unknown, disabled, unauthorized or incompatible selections fail with a typed, non-revealing error. RuntimeOS must not silently ignore a hard pin and route elsewhere.

### 4. Define fallback semantics as part of the pin

A hard pin constrains the entire execution attempt, including retries and failover:

- A provider pin may fail over only to another eligible model under the same pinned provider, if the request did not also pin a model.
- A model pin may retry the same pinned model through its configured reliability policy; it must not fail over to a different model.
- Provider/model fallback outside the hard constraint is prohibited.
- If no candidate remains after policy/capability filtering, fail before provider invocation.

Soft preferences retain today's behavior: they influence ranking but do not prohibit fallback.

### 5. Keep policy ownership separate from the request

A request can narrow the candidate set, but cannot expand tenant permissions, bypass provider/model allowlists, force platform-funded credentials or override regional/security policy. Tenant and platform policy remain authoritative.

### 6. Contract and metadata evolution

- Preserve the current frozen v1 contract until this ADR is accepted and a backward-compatibility review is complete.
- If adopted, add only optional fields and explicit validation; do not create a new API version solely for these optional constraints.
- Record requested and selected provider/model identities, whether the selection was pinned or automatic, and a normalized route-decision reason.
- Do not expose internal scoring weights, policy expressions, credential references or secrets.
- Generate the published OpenAPI contract from the canonical Zod schemas, consistent with ADR-0027.

## Consequences

- Applications can request deterministic provider/model execution for controlled use cases without replacing task-oriented routing.
- Hard constraints are enforceable and observable rather than best-effort hints.
- Policy Engine candidate filtering and fallback-plan assembly need a clear contract for hard constraints.
- Authorization and model-registry validation must happen before credential resolution and provider invocation.
- Test coverage must prove that a hard pin is never bypassed during fallback, including streaming and pipeline execution.
- The v1 request contract remains unchanged until the architecture decision is accepted.

## Alternatives considered

1. **Keep provider/model selection entirely internal.** Rejected as the only option: it prevents legitimate consumer use cases that need reproducible model selection.
2. **Treat provider/model fields as soft preferences.** Rejected for a caller that explicitly asks for a particular provider/model: silent fallback violates the requested constraint.
3. **Allow arbitrary provider/model IDs and trust the caller.** Rejected: identifiers do not grant entitlement and can bypass tenant policy.
4. **Expose raw model parameters in the request.** Rejected: it couples consumers to provider APIs and bypasses normalized runtime policy.
5. **Create a provider-specific endpoint per vendor.** Rejected: it fragments the gateway contract and undermines provider neutrality.

## Follow-on decisions required

1. Confirm whether both provider and model pins are required in the first release, or whether provider-only selection is sufficient initially.
2. Decide whether model IDs are globally unique and stable across provider adapters.
3. Confirm the exact authorization policy shape and relationship to ADR-0030.
4. Confirm fallback semantics for provider-only pins and for model pins.
5. Decide whether a future caller-visible soft provider/model preference should be separate from hard constraints or remain policy-only.

## Relationship to other decisions

- ADR-0001: frozen v1 contract and additive evolution.
- ADR-0027: generated OpenAPI from canonical Zod schemas.
- ADR-0028: authenticated tenant binding.
- ADR-0029 / ADR-0030: principal identity and default-deny authorization.
- ADR-0031: credential ownership and platform-spend eligibility.
- Phase 0 baseline: `docs/phase0/PHASE-0-CONTRACT-SECURITY-BASELINE.md`.


## Resolution

The open follow-on questions in this proposal are resolved by accepted [ADR-0036](0036-runtimeos-durable-foundations-identity-and-governance.md). ADR-0036 is the binding implementation decision and supersedes any conflicting provisional option in this historical proposal. This ADR is retained for context and rationale; implementation status is tracked separately in the RuntimeOS R-00–R-41 feature register.
