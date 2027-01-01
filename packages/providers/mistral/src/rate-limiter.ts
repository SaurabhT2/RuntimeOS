import { createGatewayError } from "@ai-gateway/provider-sdk";

/**
 * Optional adapter-level token-bucket limiter. Two independent buckets
 * enforce operator-configured request and token ceilings. No provider-wide
 * defaults are assumed because Mistral limits vary by account and model.
 *
 * "Proactive" here means: if there is enough headroom, `acquire()`
 * resolves immediately; if not, it waits for the bucket to refill *as
 * long as that wait still fits inside the caller's `timeoutMs` budget*.
 * If the wait would not fit, it fails fast with a `RATE_LIMITED`
 * `GatewayError` immediately, rather than waiting out the clock and then
 * failing with a `TIMEOUT` anyway â€” a wasted round-trip either way, but
 * the immediate failure at least reports the *true* cause (this package's
 * README, Engineering Decisions).
 */
export interface TokenBucketOptions {
  requestsPerMinute?: number;
  tokensPerMinute?: number;
  /** Injectable clock (ms since epoch), test seam only. Defaults to `Date.now`. */
  now?: () => number;
  /** Injectable delay function, test seam only. Defaults to a real `setTimeout`-based delay. */
  sleep?: (ms: number) => Promise<void>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

class Bucket {
  private tokens: number;
  private lastRefillAt: number;

  constructor(
    private readonly capacityPerMinute: number,
    private readonly now: ¶»§q«^