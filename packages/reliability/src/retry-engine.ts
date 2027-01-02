/**
 * Retry Engine (architecture Â§18.1, Â§11's `RetryEngine` interface,
 * verbatim).
 */

import { GatewayError, isGatewayError } from "@ai-gateway/core-contracts";
import type { RetryPolicy } from "./types.js";
import { computeBackoffMs, type JitterSource } from "./backoff-policies.js";

/** architecture Â§11, verbatim. */
export interface RetryExecutionOptions {
  /** Absolute deadline in the same clock domain as now. */
  deadlineAt?: number;
  /** Injectable clock; defaults to Date.now. */
  now?: () => number;
}

export interface RetryEngine {
  execute<T>(
    fn: () => Promise<T>,
    policy: RetryPolicy,
    options?: RetryExecutionOptions,
  ): Promise<T>;
}

/** Injected in tests so retry timing can be asserted without real wall-clock delays. */
export type SleepFn = (ms: number) => Promise<void>;

const realSleep: SleepFn = (ms) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });

export interface RetryEngineOptions {
  /** Overrides the delay function. Defaults to a real `setTimeout`-based sleep. */
  sleep?: SleepFn;
  /** Overrides the jitter source `computeBackoffMs` uses. Defaults to `Math.random`. */
  jitterSource?: JitterSource;
}

/**
 * Whether `error` is eligible for retry under `policy`. Retry eligibility is
 * defined purely in terms of `GatewayErrorCode` membership in
 * `policy.retryableErrorCodes` (architecture Â§18.1) â€” a thrown value that
 * isn't a `GatewayError` at all is never retried, sinc¶»§q«^