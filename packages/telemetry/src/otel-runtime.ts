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
  met¶»§q«^