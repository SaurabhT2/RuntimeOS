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
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ ok: true }));
    const getAccessToken = vi.fn().mockResolvedValue("rotated-token");
    const client = new RuntimeOSClient({
      baseUrl: "https://runtime.example",
      fetch: fetchMock,
      getAccessToken,
    });
    await client.execute(request);
    expect((fetchMock.mock.calls[0]![1]?.headers as Record<string, string>).authorization).toBe(
      "Bearer rotated-token",
    );
    expect(getAccessToken).toHaveBeenCalledOnce();
  });

  it("maps gateway errors into typed errors and preserves request IDs", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "MODEL_SELECTION_REJECTED", message: "Pinned model unavailable" } },
          400,
        ),
      );
    const client = new RuntimeOSClient({ baseUrl: "https://runtime.example", fetch: fetchMock });
    await expect(client.execute(request, { requestId: "req-error" })).rejects.toMatchObject({
      code: "MODEL_SELECTION_REJECTED",
      status: 400,
      requestId: "req-error",
      retryable: false,
    });
  });

  it("marks transient HTTP failures as retryable", async () => {
    const client = new RuntimeOSClient({
      baseUrl: "https://runtime.example",
      fetch: vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ message: "busy" }, 503)),
    });
    await expect(client.execute(request)).rejects.toMatchObject({
      status: 503,
      retryable: true,
    });
  });

  it("maps caller cancellation to a typed abort error", async () => {
    const controller = new AbortController();
    controller.abort();
    const client = new RuntimeOSClient({
      baseUrl: "https://runtime.example",
      fetch: vi.fn<typeof fetch>(),
    });
    await expect(client.execute(request, { signal: controller.signal })).rejects.toBeInstanceOf(
      RuntimeOSAbortError,
    );
  });

  it("parses server-sent events and JSON event data", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode('event: token\nid: 7\ndata: {"text":"hi"}\n\n'),
        );
        controller.close();
      },
    });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } }),
      );
    const client = new RuntimeOSClient({ baseUrl: "https://runtime.example", fetch: fetchMock });
    const events = [];
    for await (const event of client.stream(request)) events.push(event);
    expect(events).toEqual([{ event: "token", id: "7", data: { text: "hi" } }]);
    expect((fetchMock.mock.calls[0]![1]?.headers as Record<string, string>).accept).toBe(
      "text/event-stream",
    );
  });

  it("rejects empty base URLs", () =>
    expect(() => new RuntimeOSClient({ baseUrl: " " })).toThrow("baseUrl is required"));
});
