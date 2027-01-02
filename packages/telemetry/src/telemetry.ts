import { GatewayTracer } from "./tracer.js";
import { GatewayMeter } from "./metrics.js";
import { ConsoleLogSink, StructuredLogger, type LogSink } from "./logger.js";
import { configureOpenTelemetry, type OpenTelemetryOptions } from "./otel-runtime.js";
import type { Telemetry, Span, LogLevel } from "./types.js";

export interface CreateTelemetryOptions {
  /** Instrumentation name registered with the OTel tracer/meter. Defaults to `"@ai-gateway"`. */
  instrumentationName?: string;
  /** Where rendered log lines are written. Defaults to a {@link ConsoleLogSink}. */
  logSink?: LogSink;
  /** When present, installs OTLP/HTTP trace, metric and log exporters process-wide. */
  openTelemetry?: OpenTelemetryOptions;
}

class CompositeLogSink implements LogSink {
  constructor(private readonly sinks: LogSink[]) {}

  write(line: string): void {
    for (const sink of this.sinks) sink.write(line);
  }
}

let activeOpenTelemetryRuntime: ReturnType<typeof configureOpenTelemetry> | undefined;

class DefaultTelemetry implements Telemetry {
  private readonly tracer: GatewayTracer;
  private readonly meter: GatewayMeter;
  private readonly logger: StructuredLogger;

  constructor(options: CreateTelemetryOptions = {}) {
    const instrumentationName = options.instrumentationName ?? "@ai-gateway";
    this.tracer = new GatewayTracer(instrumentationName);
    this.meter = new GatewayMeter(instrumentationName);
    this.logger = new StructuredLogger(options.logSink);
  }

  startSpan(name:¶»§q«^