import { describe, expect, it } from "vitest";
import type { NormalizedChunk, NormalizedInvocation, ProviderAdapter, ProviderHealthSnapshot, ScopedCredential } from "@ai-gateway/provider-sdk";
import { DefaultStreamManager } from "../src/stream-manager.js";

const credential: ScopedCredential = { key: "k", scope: "workspace" };
const invocation: NormalizedInvocation = {
  modelId: "m", messages: [{ role: "user", content: "hi" }], temperature: 0.5,
  maxOutputTokens: 100, stream: true, timeoutMs: 5_000,
};

function fakeAdapter(): ProviderAdapter {
  return {
    id: "fake",
    capabilities: { supportsStreaming: true, supportsJsonMode: false, supportsToolCalling: false, supportsSystemMessages: true, maxContextTokens: 1000, rateLimits: {} },
    invoke: async () => ({ text: "", usage: { inputTokens: 0, outputTokens: 0 }, finishReason: "stop" }),
    async *invokeStream(): AsyncIterable<NormalizedChunk> { yield { delta: {}, done: true, finishReason: "stop" }; },
    healthCheck: async (): Promise<ProviderHealthSnapshot> => ({ providerId: "fake", healthy: true, lastCheckedAt: new Date().toISOString(), consecutiveFailures: 0 }),
    estimateCost: () => ({ estimatedInputTokens: 1, estimatedOutputTokens: 1, estimatedCostUsd: 0 }),
  };
}

describe("DefaultStreamManager cancellation", () => {
  it("aborts the provider operation and yields a cancelled terminal chunk when cancellation interrupts an in-flight read", async () => {
    const manager = new DefaultStreamManager();
    let providerSignal: AbortSignal | undefined;
    const adapter = fakeAdapter();
    adapter.invokeStream = async function* (_req, _cred, signal) {
      providerSignal = signal;
      await new Promise<never>((_resolve, reject) => {
        if (signal?.aborted) { reject(new DOMException("aborted", "AbortError")); return; }
        signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      });
      yield { delta: {}, done: true, finishReason: "stop" };
    };
    const iterator = manager.openStream(adapter, invocation, credential, "cancel-in-flight");
    const pending = iterator.next();
    await Promise.resolve();
    manager.cancel("cancel-in-flight");
    await expect(pending).resolves.toMatchObject({ value: { delta: {}, done: true, finishReason: "cancelled" }, done: false });
    expect(providerSignal?.aborted).toBe(true);
    await expect(iterator.next()).resolves.toMatchObject({ done: true });
    expect(manager.isOpen("cancel-in-flight")).toBe(false);
  });

  it("aborts an in-flight provider read immediately when the consumer calls return", async () => {
    const manager = new DefaultStreamManager();
    let providerSignal: AbortSignal | undefined;
    const adapter = fakeAdapter();
    adapter.invokeStream = async function* (_req, _cred, signal) {
      providerSignal = signal;
      yield { delta: { text: "first" }, done: false };
      await new Promise<never>((_resolve, reject) => {
        if (signal?.aborted) { reject(new DOMException("aborted", "AbortError")); return; }
        signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      });
      yield { delta: {}, done: true, finishReason: "stop" };
    };
    const iterator = manager.openStream(adapter, invocation, credential, "return-in-flight");
    await expect(iterator.next()).resolves.toMatchObject({ value: { delta: { text: "first" }, done: false } });
    const pending = iterator.next();
    await Promise.resolve();
    const closing = iterator.return(undefined);
    expect(providerSignal?.aborted).toBe(true);
    await expect(pending).resolves.toMatchObject({ value: { delta: {}, done: true, finishReason: "cancelled" }, done: false });
    await expect(closing).resolves.toMatchObject({ done: true });
    expect(manager.isOpen("return-in-flight")).toBe(false);
  });
});
