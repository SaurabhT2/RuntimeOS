import { describe, expect, it } from "vitest";
import type { NormalizedInvocation, ScopedCredential } from "@ai-gateway/provider-sdk";
import { MistralAdapter } from "../src/mistral-adapter.js";

const credential: ScopedCredential = { key: "test-key", scope: "workspace" };
const invocation: NormalizedInvocation = {
  modelId: "test-model",
  messages: [{ role: "user", content: "hello" }],
  temperature: 0,
  maxOutputTokens: 16,
  stream: false,
  timeoutMs: 5_000,
};

function abortableFetch(): typeof fetch {
  return (_input, init) =>
    new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) {
        reject(new DOMException("aborted", "AbortError"));
        return;
      }
      signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), {
        once: true,
      });
    });
}

describe("MistralAdapter cancellation", () => {
  it("aborts an in-flight non-streaming provider request and reports CANCELLED", async () => {
    const adapter = new MistralAdapter({ fetchImpl: abortableFetch() });
    const caller = new AbortController();

    const pending = adapter.invoke(invocation, credential, caller.signal);

    caller.abort();
    await expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
  });

  it("aborts an in-flight streaming provider request and reports CANCELLED", async () => {
    const adapter = new MistralAdapter({ fetchImpl: abortableFetch() });
    const caller = new AbortController();
    const pending = adapter
      .invokeStream({ ...invocation, stream: true }, credential, caller.signal)
      .next();


    caller.abort();
    await expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
  });
});
