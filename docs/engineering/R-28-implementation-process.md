# R-28 implementation process: retry and recovery

**Date:** 2027-01-02  
**Repository:** SaurabhT2/RuntimeOS  
**Requirement:** R-28 — Retry and recovery

## Objective

Validate and close the existing retry/recovery path against transient and permanent provider faults, bounded retry attempts, deterministic backoff, request deadlines and fallback recovery. A retry must never start after the request deadline, and retry delay must not consume the remaining deadline.

## Implementation

1. Extended RetryEngine.execute with optional execution options containing an absolute deadlineAt and injectable clock. Existing callers remain source-compatible.
2. Added fail-fast runtime validation for retry policy attempt counts, delay values, backoff strategy, retryable-code collection and finite deadlines.
3. The retry engine checks the deadline before every attempt, before waiting for backoff and after the wait. If the next backoff would reach or exceed the remaining budget, it returns a typed GatewayError(TIMEOUT) without sleeping or issuing another provider call.
4. The orchestrator passes its request deadline into the retry engine. It recomputes NormalizedInvocation.timeoutMs for each provider attempt using the current remaining request budget, rather than reusing the first attempt's timeout.
5. Preserved the explicit retry classification contract: only typed GatewayError values whose codes are present in RetryPolicy.retryableErrorCodes are retried. Unclassified exceptions and non-allowlisted error codes are not retried. Retry exhaustion can proceed through the existing provider fallback plan; permanent request/provider errors retain terminal handling.
6. Existing exponential, linear and no-delay backoff policies, capped delay and optional full jitter remain the policy mechanisms. No retry is attempted outside the configured attempt budget.

## Validation

- Reliability package: 53 passed, 2 skipped. Includes deterministic deadline expiry, backoff-budget refusal, post-sleep deadline recheck, transient recovery within budget, invalid policy/deadline inputs, retry classification and backoff property tests.
- Orchestrator package: 68 passed. Includes retry recovery, retry exhaustion/fallback, permanent-failure no-retry behavior and a new integration test proving per-attempt provider timeout shrinks from the original request budget to the remaining budget.
- Full workspace build, lint, typecheck, test suite, dependency-graph check and Prettier format check passed locally.
- Hosted GitHub Actions run #449 (ID 53254757180) passed on final R-28 implementation commit 038905f9642c262c5c71bae6326aed375a18c8cb. Format, build, migrations, dependency graph, lint, typecheck, full coverage tests, live Vault Transit integration and coverage upload all passed.

## Scope boundary

R-28 validates retry and fallback orchestration within one request's deadline. It does not claim cross-replica retry coordination, distributed circuit-breaker state (R-29), streaming retry/failover semantics (R-30), or durable execution replay/idempotency (R-38).
