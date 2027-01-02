import { describe, expect, it, vi } from "vitest";
import { GatewayError } from "@ai-gateway/core-contracts";
import { DefaultRetryEngine } from "../src/retry-engine.js";
import { DEFAULT_RETRY_POLICY, type RetryPolicy } from "../src/types.js";

function policy(overrides: Partial<RetryPolicy> = {}): RetryPolicy {
  return { ...DEFAULT_RETRY_POLICY, ...overrides };
}

describe("DefaultRetryEngine", () => {
  it("returns the result on first success without sleeping", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const engine = new DefaultRetryEngine({ sleep });
    const fn = vi.fn().mockResolvedValue("ok");

    const result = await engine.execute(fn, policy());

    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("retries a retryable error up to maxAttempts, then succeeds", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const engine = new DefaultRetryEngine({ sleep, jitterSource: () => 1 });
    let calls = 0;
    const fn = vi.fn().mockImplementation(async () => {
      calls += 1;
      if (calls < 3) {
        throw new GatewayError("RATE_LIMITED", "slow down", true);
      }
      return "ok";
    });

    const result = await engine.execute(fn, policy({ maxAttempts: 5 }));

    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("throws the final error once maxAttempts is exhausted", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const engine = new DefaultRetryEngine({ sleep });
    const err = new GatewayError("TIMEOUT", "too slow", true);
    const fn = vi.fn().mockRejectedValue(err);

    await expect(engine.execute(fn, policy({ maxAttempts: 3 }))).rejects.toBe(err);
    expect(fn).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("does not retry a non-retryable GatewayError code", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const engine = new DefaultRetryEngine({ sleep });
    const err = new GatewayError("CONTENT_FILTERED", "blocked", false);
    const fn = vi.fn().mockRejectedValue(err);

    await expect(engine.execute(fn, policy({ maxAttempts: 5 }))).rejects.toBe(err);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("does not retry a thrown value that is not a GatewayError", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const engine = new DefaultRetryEngine({ sleep });
    const err = new Error("boom");
    const fn = vi.fn().mockRejectedValue(err);

    await expect(engine.execute(fn, policy({ maxAttempts: 5 }))).rejects.toBe(err);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("skips sleeping when backoff is 'none'", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const engine = new DefaultRetryEngine({ sleep });
    let calls = 0;
    const fn = vi.fn().mockImplementation(async () => {
      calls += 1;
      if (calls < 2) throw new GatewayError("TIMEOUT", "slow", true);
      return "ok";
    });

    await engine.execute(fn, policy({ backoff: "none", maxAttempts: 3 }));

    expect(sleep).not.toHaveBeenCalled();
  });

  it("uses a real (unmocked) sleep by default and still completes retries", async () => {
    const engine = new DefaultRetryEngine(); // no injected `sleep` — exercises the real setTimeout path
    let calls = 0;
    const fn = vi.fn().mockImplementation(async () => {
      calls += 1;
      if (calls < 2) throw new GatewayError("TIMEOUT", "slow", true);
      return "ok";
    });

    const result = await engine.execute(
      fn,
      policy({ maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 5 }),
    );

    expect(result).toBe("ok");
    expect(calls).toBe(2);
  });

  it("DEFAULT_RETRY_POLICY matches architecture §18.1's stated default", () => {
    expect(DEFAULT_RETRY_POLICY).toEqual({
      maxAttempts: 2,
      backoff: "exponential",
      baseDelayMs: 200,
      maxDelayMs: 4000,
      jitter: true,
      retryableErrorCodes: ["RATE_LIMITED", "TIMEOUT"],
    });
  });

  it("rejects a policy with maxAttempts < 1 before calling fn", async () => {
    const engine = new DefaultRetryEngine();
    const fn = vi.fn();

    await expect(engine.execute(fn, policy({ maxAttempts: 0 }))).rejects.toThrow(RangeError);
    expect(fn).not.toHaveBeenCalled();
  });
  it("does not start an attempt after the absolute deadline has elapsed", async () => {
    const engine = new DefaultRetryEngine();
    const fn = vi.fn().mockResolvedValue("late");

    await expect(
      engine.execute(fn, policy(), { deadlineAt: 100, now: () => 100 }),
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof GatewayError && error.code === "TIMEOUT",
    );
    expect(fn).not.toHaveBeenCalled();
  });

  it("does not sleep when the next backoff would consume the remaining deadline", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const engine = new DefaultRetryEngine({ sleep, jitterSource: () => 1 });
    const fn = vi.fn().mockRejectedValue(new GatewayError("RATE_LIMITED", "busy", true));

    await expect(
      engine.execute(
        fn,
        policy({ maxAttempts: 4, baseDelayMs: 50, maxDelayMs: 50, jitter: false }),
        { deadlineAt: 150, now: () => 100 },
      ),
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof GatewayError && error.code === "TIMEOUT",
    );
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("rechecks the deadline after sleep before starting another attempt", async () => {
    let now = 0;
    const sleep = vi.fn().mockImplementation(async (ms: number) => {
      now += ms + 50;
    });
    const engine = new DefaultRetryEngine({ sleep, jitterSource: () => 1 });
    const fn = vi.fn().mockRejectedValue(new GatewayError("TIMEOUT", "provider timeout", true));

    await expect(
      engine.execute(
        fn,
        policy({ maxAttempts: 3, baseDelayMs: 25, maxDelayMs: 25, jitter: false }),
        { deadlineAt: 75, now: () => now },
      ),
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof GatewayError && error.code === "TIMEOUT",
    );
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(25);
  });

  it("recovers from a transient provider fault when retry and backoff fit the deadline", async () => {
    let now = 0;
    const sleep = vi.fn().mockImplementation(async (ms: number) => {
      now += ms;
    });
    const engine = new DefaultRetryEngine({ sleep, jitterSource: () => 1 });
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new GatewayError("RATE_LIMITED", "busy", true))
      .mockResolvedValueOnce("recovered");

    await expect(
      engine.execute(
        fn,
        policy({ maxAttempts: 2, baseDelayMs: 25, maxDelayMs: 25, jitter: false }),
        { deadlineAt: 100, now: () => now },
      ),
    ).resolves.toBe("recovered");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(25);
  });

  it("rejects non-finite retry deadlines and invalid delay configuration", async () => {
    const engine = new DefaultRetryEngine();
    const fn = vi.fn();

    await expect(
      engine.execute(fn, policy(), { deadlineAt: Number.POSITIVE_INFINITY }),
    ).rejects.toThrow(RangeError);
    await expect(engine.execute(fn, policy({ baseDelayMs: -1 }))).rejects.toThrow(RangeError);
    await expect(engine.execute(fn, policy({ maxDelayMs: Number.NaN }))).rejects.toThrow(
      RangeError,
    );
    expect(fn).not.toHaveBeenCalled();
  });
});
