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
JSON logs to stdout.

Supported gateway environment variables:

| Variable                            | Purpose                                                                 |
| ----------------------------------- | ----------------------------------------------------------------------- |
| OTEL_EXPORTER_OTLP_ENDPOINT         | Base collector URL; /v1/traces, /v1/metrics and /v1/logs are appended.  |
| OTEL_EXPORTER_OTLP_TRACES_ENDPOINT  | Optional trace endpoint override.                                       |
| OTEL_EXPORTER_OTLP_METRICS_ENDPOINT | Optional metric endpoint override.                                      |
| OTEL_EXPORTER_OTLP_LOGS_ENDPOINT    | Optional log endpoint override.                                         |
| OTEL_EXPORTER_OTLP_HEADERS          | Optional comma-separated HTTP headers, e.g. Authorization=Bearer%20.... |
| OTEL_SERVICE_NAME                   | service.name resource attribute; defaults to runtimeos-gateway.         |
| OTEL_SERVICE_VERSION                | service.version; defaults to 1.2.0.                                     |
| DEPLOYMENT_ENVIRONMENT / NODE_ENV   | deployment.environment.name.                                            |
| OTEL_TRACES_SAMPLER_ARG             | Parent-based trace sampling ratio in [0, 1]; defaults to 1.             |
| OTEL_METRIC_EXPORT_INTERVAL         | Metric export interval in milliseconds; defaults to 30000.              |

The SDK applies a parent-based ratio sampler, uses batch processors for
traces and logs, and a periodic reader for metrics. All three signals share
the same service resource. shutdownTelemetry() flushes and shuts down the
process-wide providers for graceful process termination. Use TLS and a
collector-issued credential for remote production endpoints; do not put
bearer tokens in source control or logs.

The test suite runs a local OTLP/HTTP receiver and verifies that all three
signal paths receive payloads carrying the service resource attributes. A
successful local export proves the exporter pipeline, not availability or
correctness of any external production collector.

## Usage example

```ts
import { createTelemetry } from "@ai-gateway/telemetry";

const telemetry = createTelemetry({ instrumentationName: "@ai-gateway/orchestrator" });

const span = telemetry.startSpan("execute-request", { task: "summarization" });
try {
  telemetry.log("info", "request accepted", { requestId: "req-1" });
  telemetry.recordMetric("gateway_request_duration_ms", 87, { task: "summarization" });
} finally {
  span.end(); // closes with status OK unless setStatus was called first
}
```

## Dependencies

- `@ai-gateway/core-contracts`
- `@opentelemetry/api`

## Architecture reference

§21

## Testing strategy

Unit tests assert every span closes with a status (verified against a real
in-memory OTel span exporter registered only in tests — `test/tracer.test.ts`),
every metric call is forwarded to a real OTel histogram instrument without
throwing (`test/metrics.test.ts`), and every log line conforms to the fixed
schema (`test/logger.test.ts`). No assertions are made on exporter/backend
behavior itself — that is OTel's own tested responsibility (Blueprint §8.3).
