import { describe, expect, it, vi } from "vitest";
import { RuntimeOSAbortError, RuntimeOSClient } from "../src/index.js";
import type { ExecuteRequest } from "@ai-gateway/core-contracts";

const request = { task: "summarization", input: { text: "hello" } } as ExecuteRequest;
const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("RuntimeOSClient", () => {
  it("sends typed execution with bearer auth and stable request correlation", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ output: "ok" }));
    const onRequest = vi.fn();
    const client = new RuntimeOSClient({
      baseUrl: "https://runtime.example/",
      apiKey: "secret",
      fetch: fetchMock,
      onRequest,
    });
    await expect(client.execute(request, { requestId: "req-1" })).resolves.toEqual({
      output: "ok",
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://runtime.example/v1/execute");
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer secret");
    expect((init?.headers as Record<string, string>)["x-request-id"]).toBe("req-1");
    expect(onRequest).toHaveBeenCalledWith({
      requestId: "req-1",
      method: "POST",
      url: "https://runtime.example/v1/execute",
    });
  });

  it("resolves a fresh access token for each request", async () => {
    const fetchMokkºwµç