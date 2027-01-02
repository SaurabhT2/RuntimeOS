/**
 * Retry Engine (architecture §18.1, §11's `RetryEngine` interface,
 * verbatim).
 */

import { GatewayError, isGatewayError } from "@ai-gateway/core-contracts";
import type { RetryPolicy } from "./types.js";
import { computeBackoffMs, type JitterSource } from "./backoff-policies.js";

/** architecture §11, verbatim. */
export interface RetryExecutionOptions {
  /** Absolute deadline in the same clock domain as now. */
  deadlineAt?: number;
  /** Injectable clock; defaults to Date.now. */
  now?: () => number;
  /** Abort signal checked before each attempt and during backoff. */
  signal?: AbortSignal;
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
 * `policy.retryableErrorCodes` (architecture §18.1) — a thrown value that
 * isn't a `GatewayError` at all is never retried, since translating raw
 * exceptions into `GatewayError` is the adapter boundary's job (architecture
 * §19.2), not the Retry Engine's. This keeps `RetryEngine` a pure
 * policy-execution seam: it does not itself classify errors, only consults
 * a classification its caller already produced.
 */
function isRetryable(error: unknown, policy: RetryPolicy): error is GatewayError {
  return isGatewayError(error) && policy.retryableErrorCodes.includes(error.code);
}

/**
 * Default `RetryEngine`: retries `fn` up to `policy.maxAttempts` times total
 * (the first call plus `maxAttempts - 1` retries), waiting
 * `computeBackoffMs` between attempts, and only for errors the policy
 * marks retryable. The last failure (retryable or not) is always the one
 * re-thrown to the caller — this preserves the original error's `code` for
 * whatever failover logic (Policy Engine, EM-3) runs next, rather than
 * wrapping it in a generic "retries exhausted" error.
 */
export class DefaultRetryEngine implements RetryEngine {
  private readonly sleep: SleepFn;
  private readonly jitterSource: JitterSource | undefined;

  constructor(options: RetryEngineOptions = {}) {
    this.sleep = options.sleep ?? realSleep;
    this.jitterSource = options.jitterSource;
  }

  async execute<T>(
    fn: () => Promise<T>,
    policy: RetryPolicy,
    options: RetryExecutionOptions = {},
  ): Promise<T> {
    if (!Number.isInteger(policy.maxAttempts) || policy.maxAttempts < 1) {
      throw new RangeError(
        "policy.maxAttempts must be a positive integer, got " + policy.maxAttempts,
      );
    }
    if (!Number.isFinite(policy.baseDelayMs) || policy.baseDelayMs < 0) {
      throw new RangeError("policy.baseDelayMs must be finite and >= 0, got " + policy.baseDelayMs);
    }
    if (!Number.isFinite(policy.maxDelayMs) || policy.maxDelayMs < 0) {
      throw new RangeError("policy.maxDelayMs must be finite and >= 0, got " + policy.maxDelayMs);
    }
    if (!["exponential", "linear", "none"].includes(policy.backoff)) {
      throw new RangeError("Unsupported retry backoff strategy: " + String(policy.backoff));
    }
    if (!Array.isArray(policy.retryableErrorCodes)) {
      throw new TypeError("policy.retryableErrorCodes must be an array");
    }
    if (options.deadlineAt !== undefined && !Number.isFinite(options.deadlineAt)) {
      throw new RangeError("options.deadlineAt must be finite, got " + options.deadlineAt);
    }

    const now = options.now ?? Date.now;
    const assertWithinDeadline = (): number | undefined => {
      if (options.signal?.aborted) {
        throw new GatewayError("CANCELLED", "Execution was cancelled.", false);
      }
      if (options.deadlineAt === undefined) return undefined;
      const remainingMs = options.deadlineAt - now();
      if (remainingMs <= 0) {
        throw new GatewayError(
          "TIMEOUT",
          "Execution deadline exceeded before retry could continue.",
          true,
        );
      }
      return remainingMs;
    };

    let attempt = 1;
    for (;;) {
      assertWithinDeadline();
      try {
        return await fn();
      } catch (error) {
        const exhausted = attempt >= policy.maxAttempts;
        if (exhausted || !isRetryable(error, policy)) {
          throw error;
        }
        const delayMs = this.jitterSource
          ? computeBackoffMs(attempt, policy, this.jitterSource)
          : computeBackoffMs(attempt, policy);
        const remainingMs = assertWithinDeadline();
        if (remainingMs !== undefined && delayMs >= remainingMs) {
          throw new GatewayError(
            "TIMEOUT",
            "Execution deadline would expire before the next retry attempt.",
            true,
          );
        }
        if (delayMs > 0) {
          if (!options.signal) {
            await this.sleep(delayMs);
          } else {
            await new Promise<void>((resolve, reject) => {
              const timer = setTimeout(() => {
                options.signal?.removeEventListener("abort", onAbort);
                resolve();
              }, delayMs);
              const onAbort = () => {
                clearTimeout(timer);
                options.signal?.removeEventListener("abort", onAbort);
                reject(new GatewayError("CANCELLED", "Execution was cancelled during retry backoff.", false));
              };
              options.signal?.addEventListener("abort", onAbort, { once: true });
              if (options.signal?.aborted) onAbort();
            });
          }
        }
        assertWithinDeadline();
        attempt += 1;
      }
    }
  }
}
