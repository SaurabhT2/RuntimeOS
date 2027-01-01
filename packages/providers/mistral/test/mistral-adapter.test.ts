import { describe, expect, it } from "vitest";
import { isGatewayError } from "@ai-gateway/core-contracts";
import type { NormalizedInvocation, ScopedCredential } from "@ai-gateway/provider-sdk";
import { MistralAdapter } from "../src/mistral-adapter.js";
import { TokenBucketRateLimiter } from "../src/rate-limiter.js";
import { createFakeFetch } from "./fake-fetch.js";

const credential: ScopedCredential = { key: "test-key", scope: "workspace" };

function invocation(overrides: Partial<NormalizedInvocation> = {}): NormalizedInvocation {
  return {
    modelId: "mistral-small-latest",
    messages: [{ role: "user", content: "hello" }],
    temperature: 0.5,
    maxOutputTokens: 128,
    stream: false,
    timeoutMs: 5000,
    ...overrides,
  };
}

function unlimitedRateLimiter(): TokenBucketRateLimiter {
  return new TokenBucketRateLimiter({});
}

describe("MistralAdapter.invoke", () => {
  it("sends a well-formed request and translates a successful response", async () => {
    const { fetch: fetchImpl, requests } = createFakeFetch([
      {
        kind: "json",
        status: 200,
        body: {
          id: "chatcmpl-1",
          choices: [
            { index: 0, message: { role: "assistant", content: "hi" }, finish_reason: "stop" },
          ],
          usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
        },
      },
    ]);
    const adapter = new MistralAdapter({ fetchImpl, rateLimiter: unlimitedRateLimiter() });

    const result = await ad¶»§q«^