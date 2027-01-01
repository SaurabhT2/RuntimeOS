# ADR-0038: Additive Canonical Execution Contract v1.1

**Status:** Accepted for R-09 implementation
**Date:** 2027-01-01
**Supersedes:** No prior decision; refines ADR-0001 and implements the additive provider/model-selection decision in ADR-0036.

## Context

RuntimeOS needs a stable application-facing execution contract that carries task intent, context, constraints, optional deterministic provider/model selection, route outcome and typed failures. The existing v1 request is already consumed across gateway packages and must remain compatible. Caller-provided tenant fields are assertions to be bound by authentication middleware; they are not proof of identity.

## Decision

1. Keep omission of `contractVersion` as legacy v1 behavior. The additive v1.1 marker is optional and does not invalidate existing requests or responses.
2. Preserve task/capability-based automatic routing by default. `selection` may explicitly request `automatic` or `pinned` mode. A pin requires `providerId`; optional `modelId` is provider-scoped and cannot be supplied alone.
3. A pin is a hard candidate filter, never a ranking hint. It remains subject to principal authorization, tenant allowlists, capability/context/format constraints, provider health, residency, credential ownership, rate and budget policy. RuntimeOS must return `MODEL_SELECTION_REJECTED` rather than silently route outside the pin.
4. Provider-only pins may fail over only among eligible models at that provider. Provider+model pins may retry only that model. No cross-provider or cross-model fallback is allowed for a hard model pin.
5. Responses may carry requested/selected provider and model identifiers, selection mode and a normalized decision reason. They must not expose internal scoring weights, credential references, policy expressions or secrets.
6. `AuthenticatedExecutionContext` is a separate trusted internal contract established by authentication middleware. Its principal ID/type and tenant/application scope must never be accepted from the request body as authentication evidence. Existing request tenant assertions must be bound to the authenticated tenant before authorization and execution.
7. Errors remain provider-neutral and use the existing typed envelope. Add `MODEL_SELECTION_REJECTED` for unknown, disabled, unauthorized or incompatible pins, with non-enumerating public messages.

## Compatibility and rollout

All new wire fields are optional. Existing v1 fixtures and callers retain automatic routing. The new context schema is internal and does not expand caller authority. The v1.1 marker is descriptive/negotiated metadata, not a security boundary. Contract changes require schema fixtures and compatibility tests.

## Consequences

R-09 establishes the canonical shape but does not by itself implement model-registry filtering or enforce hard pins in the routing pipeline; those are downstream execution requirements and must be covered by their own acceptance items. No raw provider-specific inference parameters are added.
