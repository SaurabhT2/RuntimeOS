import { describe, expect, it } from "vitest";
import type { NormalizedInvocation } from "@ai-gateway/provider-sdk";
import {
  fromMistralResponse,
  fromMistralStreamEvent,
  mapFinishReason,
  toMistralRequestBody,
  type MistralChatCompletionResponse,
} from "../src/openai-compat.js";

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

describe("toMistralRequestBody", () => {
  it("maps the core fields verbatim", () => {
    const body = toMistralRequestBody(invocation(), false);
    expect(body.model).toBe("mistral-small-latest");
    expect(body.messages).toEqual([{ role: "user", content: "hello" }]);
    expect(body.temperature).toBe(0.5);
    expect(body.max_tokens).toBe(128);
    expect(body.stream).toBe(false);
  });

  it("preserves an optional message name", () => {
    const body = toMistralRequestBody(
      invocation({ messages: [{ role: "tool", content: "x", name: "lookup" }] }),
      false,
    );
    expect(body.messages[0]).toEqual({ role: "tool", content: "x", name: "lookup" });
  });

  it("includes stream_options.include_usage only when streaming and requested", () => {
    expect(toMistralRequestBody(invocation({ stream: true }), true).stream_options).toEqual({
      include_usage: true,
    });
    ex¶»§q«^