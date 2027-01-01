import { describe, expect, it } from "vitest";
import { isGatewayError } from "@ai-gateway/core-contracts";
import { OllamaAdapter } from "../src/ollama-adapter.js";
const cred = { key: "test-key", scope: "workspace" as const };
const req = {
  modelId: "qwen2.5:7b",
  messages: [{ role: "user" as const, content: "hello" }],
  temperature: 0.2,
  maxOutputTokens: 64,
  stream: false,
  timeoutMs: 1000,
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("OllamaAdapter", () => {
  it("maps native chat response, usage and request options", async () => {
    let body: Record<string, unknown> = {};
    const adapter = new OllamaAdapter({
      fetchImpl: (async (_url, init) => {
        body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return json({
          message: { content: "answer" },
          done: true,
          done_reason: "stop",
          prompt_eval_count: 9,
          eval_count: 3,
        });
      }) as typeof fetch,
    });
    const result = await adapter.invoke(req, cred);
    expect(body).toMatchObject({
      model: "qwen2.5:7b",
      stream: false,
      options: { num_predict: 64 },
    });
    expect(result).toMatchObject({
      text: "answer",
      usage: { inputTokens: 9, outputTokens: 3 },
      finishReason: "stop",
    });
  });
  it("parses streamed NDJSON and terminal usage", async () => {
    const adapter = new OllamaAdapter({
      fetchImpl: (async () =>
        new Response(
          '{"message":{"content":"one"},"done":false}\n{"message":{"content":"two"},"done":false}\n{"done":true,"done_reason":"stop","prompt_eval_count":4,"eval_count":2}\n',
        )) as typeof fetch,
    });
    const chunks = [];
    for await (const chunk of adapter.invokeStream({ ...req, stream: true }, cred))
      chunks.push(chunk);
    expect(chunks.map((c) => c.delta.text).join("")).toBe("onetwo");
    expect(chunks.at(-1)).toMatchObject({ done: true, usage: { inputTokens: 4, outputTokens: 2 } });
  });
  it("checks /api/tags and reports unhealthy HTTP status", async () => {
    const ok = new OllamaAdapter({ fetchImpl: (async () => json({ models: [] })) as typeof fetch });
    expect((await ok.healthCheck(cred)).healthy).toBe(true);
    const down = new OllamaAdapter({ fetchImpl: (async () => json({}, 503)) as typeof fetch });
    expect((await down.healthCheck(cred)).healthy).toBe(false);
  });
  it("normalizes provider errors and rejects empty credentials", async () => {
    const adapter = new OllamaAdapter({
      fetchImpl: (async () => json({ error: "model missing" }, 404)) as typeof fetch,
    });
    await expect(adapter.invoke(req, cred)).rejects.toSatisfy(
      (e: unknown) => isGatewayError(e) && e.code === "INVALID_SCHEMA",
    );
    await expect(adapter.invoke(req, { ...cred, key: "" })).rejects.toSatisfy(
      (e: unknown) => isGatewayError(e) && e.code === "CREDENTIAL_INVALID",
    );
  });
  it("supports configured local cost estimates", () => {
    const adapter = new OllamaAdapter({
      pricing: { inputPer1kTokensUsd: 1, outputPer1kTokensUsd: 2 },
    });
    expect(adapter.estimateCost(req).estimatedCostUsd).toBeGreaterThan(0);
  });
});
