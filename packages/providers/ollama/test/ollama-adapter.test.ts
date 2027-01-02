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
  it("generates validated embedding vectors through the native embed endpoint", async () => {
    let url = "";
    let body: Record<string, unknown> = {};
    const adapter = new OllamaAdapter({
      fetchImpl: (async (input, init) => {
        url = String(input);
        body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return json({
          embeddings: [
            [0.1, 0.2],
            [0.3, 0.4],
          ],
        });
      }) as typeof fetch,
    });
    const result = await adapter.embed(
      { modelId: "nomic-embed-text", input: ["meeting", "question"], timeoutMs: 1000 },
      cred,
    );
    expect(url).toBe("http://127.0.0.1:11434/api/embed");
    expect(body).toEqual({
      model: "nomic-embed-text",
      input: ["meeting", "question"],
      truncate: false,
    });
    expect(result).toEqual({
      embeddings: [
        [0.1, 0.2],
        [0.3, 0.4],
      ],
      dimensions: 2,
    });
  });
  it("rejects malformed embedding vectors", async () => {
    const adapter = new OllamaAdapter({
      fetchImpl: (async () =>
        json({
          embeddings: [
            [0.1, 0.2],
            [0.2, "not-a-number"],
          ],
        })) as typeof fetch,
    });
    await expect(
      adapter.embed({ modelId: "nomic-embed-text", input: ["one", "two"], timeoutMs: 1000 }, cred),
    ).rejects.toSatisfy((e: unknown) => isGatewayError(e) && e.code === "INVALID_SCHEMA");
  });

  it("rejects empty input and malformed embedding batches", async () => {
    const empty = new OllamaAdapter({
      fetchImpl: (async () => json({ embeddings: [] })) as typeof fetch,
    });
    await expect(
      empty.embed({ modelId: "nomic-embed-text", input: [], timeoutMs: 1000 }, cred),
    ).rejects.toSatisfy(
      (error: unknown) => isGatewayError(error) && error.code === "INVALID_SCHEMA",
    );
    await expect(
      empty.embed({ modelId: "nomic-embed-text", input: [" "], timeoutMs: 1000 }, cred),
    ).rejects.toSatisfy(
      (error: unknown) => isGatewayError(error) && error.code === "INVALID_SCHEMA",
    );

    const wrongCount = new OllamaAdapter({
      fetchImpl: (async () => json({ embeddings: [] })) as typeof fetch,
    });
    await expect(
      wrongCount.embed({ modelId: "nomic-embed-text", input: ["one"], timeoutMs: 1000 }, cred),
    ).rejects.toSatisfy(
      (error: unknown) => isGatewayError(error) && error.code === "INVALID_SCHEMA",
    );

    const emptyVector = new OllamaAdapter({
      fetchImpl: (async () => json({ embeddings: [[]] })) as typeof fetch,
    });
    await expect(
      emptyVector.embed({ modelId: "nomic-embed-text", input: ["one"], timeoutMs: 1000 }, cred),
    ).rejects.toSatisfy(
      (error: unknown) => isGatewayError(error) && error.code === "INVALID_SCHEMA",
    );

    const nonArrayVector = new OllamaAdapter({
      fetchImpl: (async () => json({ embeddings: [null] })) as typeof fetch,
    });
    await expect(
      nonArrayVector.embed({ modelId: "nomic-embed-text", input: ["one"], timeoutMs: 1000 }, cred),
    ).rejects.toSatisfy(
      (error: unknown) => isGatewayError(error) && error.code === "INVALID_SCHEMA",
    );
  });

  it("maps HTTP errors, provider errors, inconsistent dimensions and transport failures", async () => {
    const httpFailure = new OllamaAdapter({
      fetchImpl: (async () => json({}, 503)) as typeof fetch,
    });
    await expect(
      httpFailure.embed({ modelId: "nomic-embed-text", input: ["one"], timeoutMs: 1000 }, cred),
    ).rejects.toSatisfy(
      (error: unknown) => isGatewayError(error) && error.code === "INTERNAL_ERROR",
    );

    const providerFailure = new OllamaAdapter({
      fetchImpl: (async () => json({ error: "model unavailable" })) as typeof fetch,
    });
    await expect(
      providerFailure.embed({ modelId: "nomic-embed-text", input: ["one"], timeoutMs: 1000 }, cred),
    ).rejects.toSatisfy(
      (error: unknown) => isGatewayError(error) && error.code === "INTERNAL_ERROR",
    );

    const inconsistent = new OllamaAdapter({
      fetchImpl: (async () => json({ embeddings: [[0.1, 0.2], [0.3]] })) as typeof fetch,
    });
    await expect(
      inconsistent.embed(
        { modelId: "nomic-embed-text", input: ["one", "two"], timeoutMs: 1000 },
        cred,
      ),
    ).rejects.toSatisfy(
      (error: unknown) => isGatewayError(error) && error.code === "INVALID_SCHEMA",
    );

    const offline = new OllamaAdapter({
      fetchImpl: (async () => {
        throw "offline";
      }) as typeof fetch,
    });
    await expect(
      offline.embed({ modelId: "nomic-embed-text", input: ["one"], timeoutMs: 1000 }, cred),
    ).rejects.toSatisfy(
      (error: unknown) => isGatewayError(error) && error.code === "INTERNAL_ERROR",
    );
  });

  it("distinguishes caller cancellation from provider timeout for embeddings", async () => {
    const controller = new AbortController();
    controller.abort();
    const cancelled = new OllamaAdapter({
      fetchImpl: (async () => {
        throw Object.assign(new Error("aborted"), { name: "AbortError" });
      }) as typeof fetch,
    });
    await expect(
      cancelled.embed(
        { modelId: "nomic-embed-text", input: ["one"], timeoutMs: 1000 },
        cred,
        controller.signal,
      ),
    ).rejects.toSatisfy((error: unknown) => isGatewayError(error) && error.code === "CANCELLED");

    const timedOut = new OllamaAdapter({
      fetchImpl: ((_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          });
        })) as typeof fetch,
    });
    await expect(
      timedOut.embed({ modelId: "nomic-embed-text", input: ["one"], timeoutMs: 5 }, cred),
    ).rejects.toSatisfy((error: unknown) => isGatewayError(error) && error.code === "TIMEOUT");
  });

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

describe("OllamaAdapter edge cases", () => {
  it("translates JSON mode and tool declarations and normalizes tool calls", async () => {
    let body: Record<string, unknown> = {};
    const adapter = new OllamaAdapter({
      fetchImpl: (async (_url, init) => {
        body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return json({
          message: {
            content: "",
            tool_calls: [{ function: { name: "search", arguments: '{"q":"runtime"}' } }],
          },
          done: true,
          done_reason: "length",
        });
      }) as typeof fetch,
    });
    const result = await adapter.invoke(
      {
        ...req,
        responseFormat: { type: "json" },
        tools: [{ name: "search", description: "Search", parameters: { type: "object" } }],
      },
      cred,
    );
    expect(body.format).toBe("json");
    expect(body.tools).toMatchObject([{ function: { name: "search" } }]);
    expect(result.finishReason).toBe("length");
    expect(result.toolCalls?.[0]).toMatchObject({ name: "search", arguments: '{"q":"runtime"}' });
  });

  it("maps auth and rate-limit statuses and wraps non-Error transport failures", async () => {
    for (const [status, code] of [
      [401, "CREDENTIAL_INVALID"],
      [429, "RATE_LIMITED"],
      [400, "INVALID_SCHEMA"],
    ] as const) {
      const adapter = new OllamaAdapter({
        fetchImpl: (async () => json({}, status)) as typeof fetch,
      });
      await expect(adapter.invoke(req, cred)).rejects.toSatisfy(
        (e: unknown) => isGatewayError(e) && e.code === code,
      );
    }
    const offline = new OllamaAdapter({
      fetchImpl: (async () => {
        throw "offline";
      }) as typeof fetch,
    });
    await expect(offline.invoke(req, cred)).rejects.toSatisfy(
      (e: unknown) => isGatewayError(e) && e.code === "INTERNAL_ERROR",
    );
    expect((await offline.healthCheck(cred)).message).toBe("offline");
  });

  it("maps stream tool calls and rejects malformed or truncated streams", async () => {
    const tools = new OllamaAdapter({
      fetchImpl: (async () =>
        new Response(
          '{"message":{"tool_calls":[{"function":{"name":"run","arguments":{"x":1}}}]},"done":false}\n{"done":true}\n',
        )) as typeof fetch,
    });
    const chunks = [];
    for await (const chunk of tools.invokeStream({ ...req, stream: true }, cred))
      chunks.push(chunk);
    expect(chunks[0]?.delta.toolCallDelta).toMatchObject([{ name: "run" }]);
    const malformed = new OllamaAdapter({
      fetchImpl: (async () => new Response("not-json\n")) as typeof fetch,
    });
    await expect(async () => {
      for await (const _ of malformed.invokeStream({ ...req, stream: true }, cred)) {
        /* consume */
      }
    }).rejects.toSatisfy((e: unknown) => isGatewayError(e) && e.code === "INTERNAL_ERROR");
    const truncated = new OllamaAdapter({
      fetchImpl: (async () =>
        new Response('{"message":{"content":"partial"},"done":false}\n')) as typeof fetch,
    });
    await expect(async () => {
      for await (const _ of truncated.invokeStream({ ...req, stream: true }, cred)) {
        /* consume */
      }
    }).rejects.toSatisfy((e: unknown) => isGatewayError(e) && e.code === "INTERNAL_ERROR");
  });

  it("maps aborted invocation and stream requests to TIMEOUT", async () => {
    const aborted = () => Object.assign(new Error("aborted"), { name: "AbortError" });
    const adapter = new OllamaAdapter({
      fetchImpl: (async () => {
        throw aborted();
      }) as typeof fetch,
    });
    await expect(adapter.invoke(req, cred)).rejects.toSatisfy(
      (e: unknown) => isGatewayError(e) && e.code === "TIMEOUT",
    );
    await expect(async () => {
      for await (const _ of adapter.invokeStream({ ...req, stream: true }, cred)) {
        /* consume */
      }
    }).rejects.toSatisfy((e: unknown) => isGatewayError(e) && e.code === "TIMEOUT");
  });
});
