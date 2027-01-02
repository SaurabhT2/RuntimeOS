import { afterEach, describe, expect, it, vi } from "vitest";
import { createProviderAbortContext } from "../src/internal/abort-context.js";

describe("createProviderAbortContext", () => {
  afterEach(() => vi.useRealTimers());

  it("propagates caller cancellation and keeps it distinct from timeout", () => {
    const caller = new AbortController();

    const context = createProviderAbortContext(5_000, caller.signal);

    caller.abort("caller disconnected");
    expect(context.signal.aborted).toBe(true);
    expect(context.cancelled()).toBe(true);
    expect(context.timedOut()).toBe(false);
    context.cleanup();
  });

  it("recognizes a caller signal that was already aborted", () => {
    const caller = new AbortController();
    caller.abort();

    const context = createProviderAbortContext(5_000, caller.signal);
    expect(context.signal.aborted).toBe(true);
    expect(context.cancelled()).toBe(true);
    expect(context.timedOut()).toBe(false);
    context.cleanup();
  });

  it("classifies the adapter deadline independently", () => {
    vi.useFakeTimers();

    const context = createProviderAbortContext(100);

    vi.advanceTimersByTime(100);
    expect(context.signal.aborted).toBe(true);
    expect(context.cancelled()).toBe(false);
    expect(context.timedOut()).toBe(true);
    context.cleanup();
  });

  it("aborts provider work when the stream owner closes early", () => {
    const context = createProviderAbortContext(5_000);

    context.abort();
    expect(context.signal.aborted).toBe(true);
    expect(context.cancelled()).toBe(true);
    expect(context.timedOut()).toBe(false);
    context.cleanup();
  });
});
