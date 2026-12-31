import { createServer, type Server } from "node:http";
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it } from "vitest";
import { proxyToGateway } from "../src/proxy.js";
import type { StudioConfig } from "../src/studio-config.js";

function baseConfig(gatewayUrl: string): StudioConfig {
  return {
    http: { host: "127.0.0.1", port: 0 },
    gatewayUrl,
    gatewayApiKey: "test-gateway-key",
  };
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("expected a bound AddressInfo");
  }
  return `http://127.0.0.1:${address.port}`;
}

async function close(server: Server | undefined): Promise<void> {
  if (!server) return;
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

describe("proxyToGateway", () => {
  let upstream: Server | undefined;
  let studio: Server | undefined;

  afterEach(async () => {
    await close(upstream);
    await close(studio);
    upstream = undefined;
    studio = undefined;
  });

  it("forwards method and body, and injects the gateway API key server-side", async () => {
    let seenAuth: string | undefined;
    let seenMethod: string | undefined;
    let seenBody = "";
    upstream = createServer((req, res) => {
      seenAuth = req.headers.authorization;
      seenMethod = req.method;
      let data = "";
      req.on("data", (chunk) => (data += chunk));
      req.on("end", () => {
        seenBody = data;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      });
    });
    const upstreamUrl = await listen(upstream);
    const config = baseConfig(upstreamUrl);
    studio = createServer((req, res) => {
      void proxyToGateway(req, res, config, "/v1/execute");
    });
    const studioUrl = await listen(studio);

    const res = await fetch(`${studioUrl}/studio-api/execute`, {
      method: "POST",
      body: JSON.stringify({ task: "x" }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(seenMethod).toBe("POST");
    expect(seenAuth).toBe("Bearer test-gateway-key");
    expect(seenBody).toBe(JSON.stringify({ task: "x" }));
  });

  it("never sends the gateway API key back to the calling client", async () => {
    upstream = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    const upstreamUrl = await listen(upstream);
    studio = createServer((req, res) => {
      void proxyToGateway(req, res, baseConfig(upstreamUrl), "/v1/execute");
    });
    const studioUrl = await listen(studio);

    const res = await fetch(`${studioUrl}/studio-api/execute`, { method: "POST" });
    expect(res.headers.get("authorization")).toBeNull();
    expect(JSON.stringify(await res.json())).not.toContain("test-gateway-key");
  });

  it("mirrors the upstream status and content-type for an ordinary JSON response", async () => {
    upstream = createServer((_req, res) => {
      res.writeHead(201, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ created: true }));
    });
    const upstreamUrl = await listen(upstream);
    studio = createServer((req, res) => {
      void proxyToGateway(req, res, baseConfig(upstreamUrl), "/v1/execute");
    });
    const studioUrl = await listen(studio);

    const res = await fetch(`${studioUrl}/studio-api/execute`, { method: "POST" });
    expect(res.status).toBe(201);
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(await res.json()).toEqual({ created: true });
  });

  it("adds no-buffering headers, forwards retry-after, and streams an SSE response chunk by chunk", async () => {
    upstream = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream", "retry-after": "5" });
      res.write("data: one\n\n");
      setTimeout(() => {
        res.write("data: two\n\n");
        res.end();
      }, 10);
    });
    const upstreamUrl = await listen(upstream);
    studio = createServer((req, res) => {
      void proxyToGateway(req, res, baseConfig(upstreamUrl), "/v1/execute/stream");
    });
    const studioUrl = await listen(studio);

    const res = await fetch(`${studioUrl}/studio-api/execute/stream`, { method: "POST" });
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(res.headers.get("connection")).toBe("keep-alive");
    expect(res.headers.get("x-accel-buffering")).toBe("no");
    expect(res.headers.get("retry-after")).toBe("5");
    expect(await res.text()).toBe("data: one\n\ndata: two\n\n");
  });

  it("returns a 502 GATEWAY_UNREACHABLE error when the upstream gateway cannot be reached", async () => {
    // Port 1 is a reserved, never-listening port — nothing to close afterward.
    const config = baseConfig("http://127.0.0.1:1");
    studio = createServer((req, res) => {
      void proxyToGateway(req, res, config, "/v1/execute");
    });
    const studioUrl = await listen(studio);

    const res = await fetch(`${studioUrl}/studio-api/execute`, { method: "POST" });
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error.code).toBe("GATEWAY_UNREACHABLE");
    expect(body.error.retryable).toBe(true);
  });

  it("ends the response with no body when the upstream response has none", async () => {
    upstream = createServer((_req, res) => {
      res.writeHead(204);
      res.end();
    });
    const upstreamUrl = await listen(upstream);
    studio = createServer((req, res) => {
      void proxyToGateway(req, res, baseConfig(upstreamUrl), "/v1/health");
    });
    const studioUrl = await listen(studio);

    const res = await fetch(`${studioUrl}/studio-api/health`);
    expect(res.status).toBe(204);
  });

  it("aborts the in-flight upstream call when the downstream client disconnects", async () => {
    let upstreamReceivedRequest = false;
    let markReceived!: () => void;
    let markUpstreamClosed!: () => void;
    const received = new Promise<void>((resolve) => {
      markReceived = resolve;
    });
    const upstreamClosed = new Promise<void>((resolve) => {
      markUpstreamClosed = resolve;
    });
    upstream = createServer((_req, res) => {
      upstreamReceivedRequest = true;
      markReceived();
      const timer = setTimeout(() => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end("{}");
      }, 5000);
      res.on("close", () => {
        clearTimeout(timer);
        markUpstreamClosed();
      });
    });
    const upstreamUrl = await listen(upstream);
    studio = createServer((req, res) => {
      void proxyToGateway(req, res, baseConfig(upstreamUrl), "/v1/execute");
    });
    const studioUrl = await listen(studio);

    const controller = new AbortController();
    const clientRequest = fetch(`${studioUrl}/studio-api/execute`, {
      method: "POST",
      signal: controller.signal,
    }).catch(() => undefined);

    await received;
    expect(upstreamReceivedRequest).toBe(true);
    controller.abort();
    await clientRequest;

    // Wait for the server-side close event rather than assuming it is
    // delivered within an arbitrary 30 ms scheduling window in CI.
    // The bounded timeout still proves cancellation is prompt relative to
    // the five-second upstream response timer.
    await expect(
      Promise.race([
        upstreamClosed,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("upstream connection was not closed")), 1000),
        ),
      ]),
    ).resolves.toBeUndefined();
  });

  it("defaults to GET when req.method is undefined", async () => {
    let seenMethod: string | undefined;
    upstream = createServer((req, res) => {
      seenMethod = req.method;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    const upstreamUrl = await listen(upstream);

    // A real IncomingMessage always has a method, so exercising the
    // `req.method ?? "GET"` fallback needs a minimal fake request
    // (method genuinely absent) rather than a real HTTP round trip.
    const fakeReq = new EventEmitter() as EventEmitter & {
      method?: string;
      [Symbol.asyncIterator]: () => AsyncIterableIterator<Buffer>;
    };
    fakeReq[Symbol.asyncIterator] = async function* () {
      // empty body
    };
    let statusWritten2: number | undefined;
    const fakeRes = Object.assign(new EventEmitter(), {
      writableEnded: false,
      writeHead: (status: number) => {
        statusWritten2 = status;
      },
      write: () => undefined,
      end: () => undefined,
    });

    await proxyToGateway(
      fakeReq as unknown as Parameters<typeof proxyToGateway>[0],
      fakeRes as unknown as Parameters<typeof proxyToGateway>[1],
      baseConfig(upstreamUrl),
      "/v1/execute",
    );

    expect(statusWritten2).toBe(200);
    expect(seenMethod).toBe("GET");
  });

  it("stops writing (without throwing) when the upstream body stream errors mid-read", async () => {
    upstream = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("data: partial\n\n");
      // Abruptly destroy the connection instead of calling res.end() —
      // simulates a dropped upstream connection mid-stream, which should
      // surface as a read error on the studio's side, not an uncaught
      // exception.
      setTimeout(() => res.destroy(), 10);
    });
    const upstreamUrl = await listen(upstream);
    studio = createServer((req, res) => {
      void proxyToGateway(req, res, baseConfig(upstreamUrl), "/v1/execute/stream");
    });
    const studioUrl = await listen(studio);

    const res = await fetch(`${studioUrl}/studio-api/execute/stream`, { method: "POST" });
    // The point of this test is that reading the (abruptly-terminated)
    // body never throws an unhandled error — it's caught and treated as
    // "nothing more to write" (src/proxy.ts). Whether the runtime
    // surfaces the partial read as a rejected .text() call or a partial
    // body depends on the HTTP client, so accept either outcome here.
    await res.text().catch(() => undefined);
  });
});
