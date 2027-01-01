import { describe, expect, it } from "vitest";
import { isGatewayError } from "@ai-gateway/core-contracts";
import { TokenBucketRateLimiter } from "../src/rate-limiter.js";

function fakeClock(startMs = 0) {
  let now = startMs;
  return {
    now: () => now,
    advance(ms: number) {
      now += ms;
    },
  };
}

describe("TokenBucketRateLimiter", () => {
  it("allows a request immediately when there is headroom", async () => {
    const clock = fakeClock();
    const limiter = new TokenBucketRateLimiter({
      requestsPerMinute: 30,
      tokensPerMinute: 6000,
      now: clock.now,
      sleep: async () => {
        throw new Error("should not sleep when headroom exists");
      },
    });
    await expect(limiter.acquire(100, 5000)).resolves.toBeUndefined();
  });

  it("waits (via the injected sleep) when the token bucket is exhausted, then succeeds", async () => {
    const clock = fakeClock();
    let sleptMs: number | undefined;
    const limiter = new TokenBucketRateLimiter({
      requestsPerMinute: 6000,
      tokensPerMinute: 60,
      now: clock.now,
      sleep: async (ms) => {
        sleptMs = ms;
        clock.advance(ms);
      },
    });

    await limiter.acquire(60, 40_000); // exhausts the 60-token bucket
    await limiter.acquire(30, 40_000); // needs to wait for partial refill

    expect(sleptMs).toBeGreaterThan(0);
  });

  it("fails fast with a retryable RATE_LIMITED GatewayError when the wait would exceed timeoutMs", async () => {
    const cloc¶»§q«^