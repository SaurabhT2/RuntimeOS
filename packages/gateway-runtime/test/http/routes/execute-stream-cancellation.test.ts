import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";
import type { GatewayApp } from "../../../src/bootstrap.js";
import { handleExecuteStream } from "../../../src/http/routes/execute-stream.js";

function fakeStreamReq(body: unknown): IncomingMessage {
  const req = new EventEmitter() as unknown as IncomingMessage & EventEmitter;
  (req as unknown as { headers: Record<string, string> }).headers = {
    authorization: "Bearer test-key",
  };
  queueMicrotask(() => {
    req.emit("data", Buffer.from(JSON.stringify(body)));
    req.emit("end");
  });
  return req;
}

function fakeRes(): ServerResponse {
  return {
    writeHead: vi.fn(),
    write: vi.fn(),
    end: vi.fn(),
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
    headersSent: false,
    writableEnded: false,
  } as unknown as ServerResponse;
}

/**
 * `req`'s `error` event (`message === "aborted"`) is Vercel's documented
 * disconnect signal for classic Node.js handlers on that platform â€” see
 * this route's own doc comment. A real HTTP client (`fetch`/
 * `AbortController`) naturally triggers `close` on disconnect, not a
 * synthetic `error` with that exact message, so this path can only be
 * exercised directly, against a minimal fake `req`/`res`/`GatewayApp`,
 * not through a real HTTP round trip.
 */
describe("handleExecuteStream error-event cancellation", () => {
  it("cancels the orchestrator when ¶»§q«^