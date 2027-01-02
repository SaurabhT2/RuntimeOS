# R-28 implementation process: retry and recovery

**Date:** 2027-01-02  
**Repository:** SaurabhT2/RuntimeOS  
**Requirement:** R-28 â€” Retry and recovery

## Objective

Validate and close the existing retry/recovery path against transient and permanent provider faults, bounded retry attempts, deterministic backoff, request deadlines and fallback recovery. A retry must never start after the request deadline, and retry delay must not consume the remaining deadline.

## Implementation

1. Extended RetryEngine.execute with optional execution options containing an absolute deadlineAt and injectable clock. Existing callers remain source-compatible.
2. Added fail-fast runtime validation for retry policy attempt counts, delay values, backoff strategy, retryable-code collection and finite deadlines.
3. The retry engine checks the deadline before every attempt, before waiting for backoff and after the wait. If the next backoff would reach or exceed the remaining budget, it returns a typed GatewayError(TIMEOUT) without sleeping or issuing another provider call.
4. The orchestrator passes its request deadline into the retry engine. It recomputes NormalizedInvocation.timeoutMs for each provider attempt using the current remaining request budget, rather than reusing the first attempt's timeout.
5. Preserved the explicit retry classification contract: only typed GatewayError values whose codes are present in RetryPolicy.retryableErrorCodes are retried. Unclassified exceptions and non-all¶»§q«^