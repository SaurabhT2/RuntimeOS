import { logs } from "@opentelemetry/api-logs";
import type { Attributes } from "@opentelemetry/api";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { Resource } from "@opentelemetry/resources";
import { LoggerProvider, BatchLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { MeterProvider, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import {
  BatchSpanProcessor,
  ParentBasedSampler,
  TraceIdRatioBasedSampler,
} from "@opentelemetry/sdk-trace-base";
import { metrics } from "@opentelemetry/api";
import type { LogSink } from "./logger.js";

export interface OpenTelemetryOptions {
  /** Base OTLP/HTTP collector URL, e.g. https://otel-collector:4318. */
  endpoint: string;
  /** Overrides the base URL for an individual OTLP signal. */
  tracesEndpoint?: string;
  metricsEndpoint?: string;
  logsEndpoint?: string;
  serviceName: string;
  serviceVersion?: string;
  environment?: string;
  /** Trace sampling ratio in [0, 1]. Parent sampling decisions are always respected. */
  sampleRatio?: number;
  /** Additional resource attributes; reserved service attributes cannot be overridden. */
  resourceAttributes?: Record<string, string>;
  /** Export interval for metrics in milliseconds. */
  metricExportIntervalMs?: number;
  headers?: Record<string, string>;
}

export interface OpenTelemetryRuntime {
  logSink: LogSink;
  shutdown(): Promise<void>;
}

function endpointFor(base: string, signal: string, override?: string): string {
  const endpoint = override ?? `${base.replace(/\/$/, "")}/v1/${signal}`;
  const parsed = new URL(endpoint);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("OTLP exporter endpoint must use http or https");
  }
  return endpoint;
}

class OpenTelemetryLogSink implements LogSink {
  private readonly logger;

  constructor(instrumentationName: string) {
    this.logger = logs.getLogger(instrumentationName);
  }

  write(line: string): void {
    let record: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(line);
      record =
        parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : { message: line };
    } catch {
      record = { message: line };
    }

    const level = typeof record.level === "string" ? record.level : "info";
    const severityNumber =
      level === "error" ? 17 : level === "warn" ? 13 : level === "debug" ? 5 : 9;
    const body = typeof record.message === "string" ? record.message : line;
    const attributes = { ...record };
    delete attributes.level;
    delete attributes.message;
    delete attributes.timestamp;

    this.logger.emit({
      severityText: level.toUpperCase(),
      severityNumber,
      body,
      attributes: attributes as Attributes,
      timestamp: Date.now(),
    });
  }
}

/**
 * Installs process-wide OTLP/HTTP exporters for traces, metrics and logs.
 * Call once from the hosting composition root. The returned shutdown method
 * flushes all three signal pipelines for graceful process termination.
 */
export function configureOpenTelemetry(options: OpenTelemetryOptions): OpenTelemetryRuntime {
  const sampleRatio = options.sampleRatio ?? 1;
  if (!Number.isFinite(sampleRatio) || sampleRatio < 0 || sampleRatio > 1) {
    throw new Error("OpenTelemetry sampleRatio must be between 0 and 1");
  }
  if (!options.serviceName.trim()) {
    throw new Error("OpenTelemetry serviceName must not be empty");
  }

  const resource = new Resource({
    ...options.resourceAttributes,
    "service.name": options.serviceName,
    ...(options.serviceVersion ? { "service.version": options.serviceVersion } : {}),
    ...(options.environment ? { "deployment.environment.name": options.environment } : {}),
  });

  const tracerProvider = new NodeTracerProvider({
    resource,
    sampler: new ParentBasedSampler({
      root: new TraceIdRatioBasedSampler(sampleRatio),
    }),
  });
  tracerProvider.addSpanProcessor(
    new BatchSpanProcessor(
      new OTLPTraceExporter({
        url: endpointFor(options.endpoint, "traces", options.tracesEndpoint),
        headers: options.headers,
      }),
    ),
  );

  const meterProvider = new MeterProvider({ resource });
  meterProvider.addMetricReader(
    new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({
        url: endpointFor(options.endpoint, "metrics", options.metricsEndpoint),
        headers: options.headers,
      }),
      exportIntervalMillis: options.metricExportIntervalMs ?? 30_000,
    }),
  );

  const loggerProvider = new LoggerProvider({ resource });
  loggerProvider.addLogRecordProcessor(
    new BatchLogRecordProcessor(
      new OTLPLogExporter({
        url: endpointFor(options.endpoint, "logs", options.logsEndpoint),
        headers: options.headers,
      }),
    ),
  );

  tracerProvider.register();
  metrics.setGlobalMeterProvider(meterProvider);
  logs.setGlobalLoggerProvider(loggerProvider);

  return {
    logSink: new OpenTelemetryLogSink(options.serviceName),
    async shutdown() {
      await Promise.all([
        tracerProvider.shutdown(),
        meterProvider.shutdown(),
        loggerProvider.shutdown(),
      ]);
    },
  };
}
