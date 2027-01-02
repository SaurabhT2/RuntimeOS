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

  startSpan(name: string, attrs?: Record<string, unknown>): Span {
    return this.tracer.startSpan(name, attrs);
  }

  recordMetric(name: string, value: number, labels?: Record<string, string>): void {
    this.meter.recordMetric(name, value, labels);
  }

  log(level: LogLevel, msg: string, fields?: Record<string, unknown>): void {
    this.logger.log(level, msg, fields);
  }
}

/** Constructs the single Telemetry implementation used across RuntimeOS. */
export function createTelemetry(options: CreateTelemetryOptions = {}): Telemetry {
  const instrumentationName = options.instrumentationName ?? "@ai-gateway";
  const runtime = options.openTelemetry ? configureOpenTelemetry(options.openTelemetry) : undefined;
  if (runtime) activeOpenTelemetryRuntime = runtime;
  const sinks = [options.logSink ?? new ConsoleLogSink()];
  if (runtime) sinks.push(runtime.logSink);
  return new DefaultTelemetry({
    instrumentationName,
    logSink: sinks.length === 1 ? sinks[0] : new CompositeLogSink(sinks),
  });
}

/** Flushes and shuts down the process-wide OTLP exporters installed by createTelemetry. */
export async function shutdownTelemetry(): Promise<void> {
  const runtime = activeOpenTelemetryRuntime;
  activeOpenTelemetryRuntime = undefined;
  await runtime?.shutdown();
}
