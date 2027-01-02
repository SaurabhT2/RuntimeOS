import { createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createTelemetry, shutdownTelemetry } from "../src/index.js";

describe("configured OTLP runtime", () => {
  let server: ReturnType<typeof createServer> | undefined;

  afterEach(async () => {
    await shutdownTelemetry();
    if (server?.listening) {
      await new Promise<void>((resolve, reject) =>
        server!.close((error) => (error ? reject(error) : resolve())),
      );
    }
    server = undefined;
  });

  it("exports traces, metrics and structured logs with a shared service resource", async () => {
    const paths: string[] = [];
    const payloads: Buffer[] = [];
    server = createServer((request, response) => {
      paths.push(request.url ?? "");
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      request.on("end", () => {
        payloads.push(Buffer.concat(chunks));
        response.writeHead(200, { "content-type": "application/x-protobuf" });
        response.end();
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("OTLP test server did not bind");

    const telemetry = createTelemetry({
      instrumentationName: "runtimeos-exporter-test",
      logSink: { write: () => undefined },
      openTelemetry: {
        endpoint: `http://¶»§q«^