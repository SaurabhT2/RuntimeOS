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

  it("throws the final error once maxAttempts is e¶»§q«^