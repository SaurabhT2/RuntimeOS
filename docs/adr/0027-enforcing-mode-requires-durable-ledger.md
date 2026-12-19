# ADR-0027: Budget enforcing mode requires an explicitly injected durable ledger

**Status:** Accepted for RuntimeOS governance hardening
**Date:** 2026-12-19
**Format:** Context / Decision / Consequences / Alternatives

## Context

ADR-0022 requires the budget ledger to be backed by durable database storage, with Redis permitted only as a read-through cache. The existing `InMemoryBudgetLedger` is a reference/test implementation and loses all usage when its process exits. Before this change, `gateway-runtime` constructed that in-memory implementation unconditionally whenever budget policies were configured, including when `budgetEnforcementMode` was `"enforcing"`.

That created a dangerous mismatch: a deployment could appear to enforce cumulative budgets while process restarts erased the history used to make those decisions.

## Decision

When all three conditions hold — budget policies are configured, the Strategy Layer is enabled, and enforcement mode resolves to `"enforcing"` — `bootstrap()` must receive an explicit `DurableBudgetLedger` through `BootstrapOverrides.durableBudgetLedger`. Otherwise startup fails before the gateway accepts requests.

`DurableBudgetLedger` extends the existing `BudgetLedger` contract with an explicit `durability: "durable"` attestation. The adapter contract requires persistence across process restarts and concurrency-safe writes. The marker is not a cryptographic or runtime verification of the backing store; each composition root remains responsible for injecting only an implementation whose guarantees have been independently verified.

Shadow mode retains the in-memory default for development and observation. This decision does not introduce a database dependency or provision a database. It does not claim that a production durable adapter exists yet.

## Consequences

- An enforcing deployment without an injected durable adapter fails closed at startup instead of silently using ephemeral accounting.
- Existing shadow-mode and non-governed deployments retain their current behavior.
- Tests may use an explicitly marked in-memory test double to exercise enforcement semantics; this does not qualify that test double for production use.
- Node and Vercel composition roots must inject a verified durable adapter before enabling enforcement. Until then, production enforcement is intentionally unavailable.
- Atomic quota reservations, resource-based quotas, owner-level tenant mapping, and provider-exclusion propagation remain separate work items.

## Alternatives considered

1. **Continue using the in-memory ledger in enforcing mode.** Rejected because process restarts erase usage and violate ADR-0022.
2. **Silently downgrade enforcing mode to shadow mode.** Rejected because the operator would believe enforcement was active when it was not.
3. **Provision a new database in this change.** Rejected because ADR-0022 calls for the existing durable database and this increment must not add infrastructure or billing exposure.
4. **Claim that the type marker proves durability.** Rejected. It is an explicit adapter attestation; deployment configuration and independent adapter verification remain required.
