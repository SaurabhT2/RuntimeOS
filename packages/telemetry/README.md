# @ai-gateway/telemetry

**Status:** implemented (EM-1). Wraps OpenTelemetry (tracing, metrics) and
structured logging behind the single `Telemetry` interface every other
package depends on (architecture §21, §11; Blueprint §8.3).

## Public API

- `Telemetry` — `startSpan(name, attrs?)`, `recordMetric(name, value, labels?)`,
  `log(level, msg, fields?)` (architecture §11, unchanged).
- `createTelemetry(options?)` — constructs the default `Telemetry`
  implementation. `options.instrumentationName` names the OTel
  tracer/meter; `options.logSink` overrides where log lines are written
  (defaults to stdout via `ConsoleLogSink`).
- `Span` — re-exported from `@opentelemetry/api`; every span returned by
  `startSpan` is guaranteed to close with an explicit status (`OK` by
  default if the caller never calls `setStatus`) once `end()` is called.
- `renderLogLine(level, message, fields?)` — pure function producing one
  JSON log line matching the fixed core schema (`timestamp`, `level`,
  `requestId`, `traceId`, `tenant`, `message`, `...context`).

## OTLP/HTTP exporters

The createTelemetry API can install process-wide OpenTelemetry SDK providers
and OTLP/HTTP exporters for traces, metrics and logs. The gateway composition
root reads standard OTEL environment variables and enables exporters when a base endpoint or all three signal-specific
endpoints are supplied. Without an endpoint, the API
remains inert/no-op for traces and metrics and continues writing structured
JSON���q�^