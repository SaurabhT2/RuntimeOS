# R-32 â€” OpenTelemetry Exporters

**Status:** implementation and exporter-pipeline validation complete.

## Delivered

- Added OpenTelemetry SDK providers and OTLP/HTTP exporters for traces,
  metrics and logs in @ai-gateway/telemetry.
- Added parent-based ratio sampling with strict [0, 1] validation.
- Applies common resource attributes: service.name, service.version,
  deployment.environment.name, plus optional custom attributes.
- Supports a shared collector endpoint or per-signal endpoint overrides,
  optional HTTP headers, batched span/log processors and a periodic metric
  reader.
- Wired the gateway composition root to standard environment variables:
  OTEL_EXPORTER_OTLP_ENDPOINT, OTEL_EXPORTER_OTLP_TRACES_ENDPOINT,
  OTEL_EXPORTER_OTLP_METRICS_ENDPOINT, OTEL_EXPORTER_OTLP_LOGS_ENDPOINT,
  OTEL_EXPORTER_OTLP_HEADERS, OTEL_SERVICE_NAME, OTEL_SERVICE_VERSION,
  OTEL_TRACES_SAMPLER_ARG, and OTEL_METRIC_EXPORT_INTERVAL.
- Exporters are enabled when a base endpoint or all three per-signal
  endpoints are supplied. Partial per-signal configuration without a base
  endpoint is rejected. With no endpoint, existing local/test no-op behavior
  remains and JSON logs continue to stdout.
- Exposed shutdownTelemetry() to flush and shut down process-wide providers
  during graceful process termination.

## Validation

- pnpm --filter @ai-gateway/telemetry test
  - 5 files passed; 22 tests passed.
  - A local OTLP/HTTP receiver confirmed requests to /v1/traces,
    /v1/metrics, and ¶»§q«^