# R-31 — Execution Audit Trail

**Status:** implementation and validation complete.

## Delivered

- Correlates non-streaming and streaming executions with requestId, caller
  correlationId, trace ID when an SDK is registered, and tenant identity.
- Records the policy decision and selected provider/model/model class before
  provider invocation.
- Records the resolved credential scope and its non-secret
  credentialReference pointer. The decrypted credential key is never added
  to audit events, spans, or error details.
- Records terminal success, failure, and caller cancellation. Non-streaming
  success records provider/model, usage tokens, estimated cost, retry count,
  and failover status.
- Keeps the events on the shared Telemetry.log seam so they are emitted as
  structured JSON to stdout and forwarded to OTLP logs when configured.

## Validation

- pnpm --filter @ai-gateway/credential-resolver test
  - 13 files passed; 195 tests passed, 1 skipped.
  - Resolution-chain assertions verify the non-secret pointer accompanies
    the credential while the decrypted key remains separate.
- pnpm --filter @ai-gateway/orchestrator test
  - 6 files passed; 70 tests passed.
  - Audit regression verifies policy, credential reference, usage and
    terminal outcome are linked by correlation ID and trace ID; asserts the
    secret key is absent from emitted audit events.
  - Streaming execution path emits equivalent policy, credential and
    terminal outcome records, including cancellation/failure distinctions.

## Boundaries

The audit trail is emitted through configured telemetry sinks. Durable
retention, access control, redaction policy, and tamper-evident storage are
collector/platform responsibilities; this release does not claim to create a
separate immutable audit database.
