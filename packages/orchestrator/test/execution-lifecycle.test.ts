import { describe, expect, it } from "vitest";
import { ExecutionLifecycleRegistry } from "../src/execution-lifecycle.js";

describe("ExecutionLifecycleRegistry", () => {
  it("tracks correlation and immutable terminal state", () => {
    let now = 10;
    const registry = new ExecutionLifecycleRegistry({ now: () => now });
    expect(registry.start("r-1", "c-1")).toMatchObject({
      state: "accepted",
      correlationId: "c-1",
    });
    registry.transition("r-1", "planning");
    now = 20;
    const terminal = registry.transition("r-1", "succeeded");
    expect(terminal).toMatchObject({
      state: "succeeded",
      createdAt: 10,
      updatedAt: 20,
      terminalAt: 20,
    });
    expect(() => registry.transition("r-1", "failed", "INTERNAL_ERROR")).toThrow(
      /Terminal execution state/,
    );
    expect(registry.get("r-1")).toEqual(terminal);
  });

  it("evicts oldest entries when the configured capacity is reached", () => {
    const registry = new ExecutionLifecycleRegistry({ maxEntries: 2, now: () => 1 });
    registry.start("a");
    registry.start("b");
    registry.start("c");
    expect(registry.snapshot().map((item) => item.requestId)).toEqual(["b", "c"]);
  });

  it("expires records after the configured retention window", () => {
    let now = 100;
    const registry = new ExecutionLifecycleRegistry({ retentionMs: 50, now: () => now });
    registry.start("a");
    now = 151;
    expect(registry.get("a")).toBeUndefined();
  });

  it("validates capacity and retention configuration", () => {
    expect(() => new ExecutionLifecycleRegistry({ maxEntries: 0 })).toThrow(RangeError);
    expect(() => new ExecutionLifecycleRegistry({ retentionMs: 0 })).toThrow(RangeError);
  });
});
