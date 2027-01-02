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
        endpoint: `http://127.0.0.1:${address.port}`,
        serviceName: "runtimeos-exporter-test",
        serviceVersion: "test",
        environment: "test",
        sampleRatio: 1,
        metricExportIntervalMs: 60_000,
      },
    });

    const span = telemetry.startSpan("runtimeos.test.execution", {
      "runtimeos.request_id": "request-test-1",
    });
    span.setStatus({ code: 1 });
    span.end();
    telemetry.recordMetric("runtimeos.test.executions", 1, { outcome: "success" });
    telemetry.log("info", "runtimeos test execution", {
      requestId: "request-test-1",
      tenant: "tenant-test",
    });

    await shutdownTelemetry();

    expect(paths).toContain("/v1/traces");
    expect(paths).toContain("/v1/metrics");
    expect(paths).toContain("/v1/logs");
    const exportedPayload = Buffer.concat(payloads);
    expect(exportedPayload.includes(Buffer.from("runtimeos-exporter-test"))).toBe(true);
    expect(exportedPayload.includes(Buffer.from("service.name"))).toBe(true);
    expect(exportedPayload.includes(Buffer.from("service.version"))).toBe(true);
    expect(exportedPayload.includes(Buffer.from("deployment.environment.name"))).toBe(true);
  });

  it("supports signal-specific endpoints, optional resource fields and all log severities", async () => {
    const telemetry = createTelemetry({
      instrumentationName: "runtimeos-signal-endpoints-test",
      logSink: { write: () => undefined },
      openTelemetry: {
        endpoint: "http://127.0.0.1:4318",
        tracesEndpoint: "http://127.0.0.1:4319/v1/traces",
        metricsEndpoint: "http://127.0.0.1:4320/v1/metrics",
        logsEndpoint: "http://127.0.0.1:4321/v1/logs",
        serviceName: "runtimeos-signal-endpoints-test",
        sampleRatio: 0,
        resourceAttributes: { "service.namespace": "runtimeos-tests" },
        headers: { authorization: "Bearer test-token" },
      },
    });
    telemetry.log("debug", "debug severity");
    telemetry.log("warn", "warn severity");
    telemetry.log("error", "error severity");
    await shutdownTelemetry();
  });

  it("rejects non-HTTP collector endpoints", () => {
    expect(() =>
      createTelemetry({
        openTelemetry: {
          endpoint: "ftp://collector:4318",
          serviceName: "runtimeos-invalid-endpoint",
        },
      }),
    ).toThrow("OTLP exporter endpoint must use http or https");
  });

  it("rejects an empty service name", () => {
    expect(() =>
      createTelemetry({
        openTelemetry: {
          endpoint: "http://127.0.0.1:4318",
          serviceName: " ",
        },
      }),
    ).toThrow("serviceName must not be empty");
  });

  it("rejects invalid sampling ratios before registering providers", () => {
    expect(() =>
      createTelemetry({
        openTelemetry: {
          endpoint: "http://127.0.0.1:4318",
          serviceName: "runtimeos-invalid-sampler",
          sampleRatio: 1.01,
        },
      }),
    ).toThrow("sampleRatio must be between 0 and 1");
  });
});
