# @ai-gateway/client-sdk

Typed TypeScript client for applications integrating with RuntimeOS. It uses the canonical `@ai-gateway/core-contracts` request/response types and does not contain provider-specific inference logic.

## Create a client

```ts
import { createRuntimeOSClient, type ExecuteRequest } from "@ai-gateway/client-sdk";

const runtime = createRuntimeOSClient({
  baseUrl: process.env.RUNTIMEOS_URL!,
  getAccessToken: async () => getApplicationAccessToken(),
  timeoutMs: 30_000,
});

const request: ExecuteRequest = {
  task: "summarization",
  input: { text: "Summarize this content." },
};
const result = await runtime.execute(request);
```

## Authentication and request correlation

Use `getAccessToken` when tokens rotate or require refresh; it is called for every request. `apiKey` is available for static bearer credentials. Never place credentials in source control. The SDK generates an `x-request-id` unless `requestId` is supplied. `onRequest`, `onResponse`, and `onError` callbacks expose request metadata and duration for application telemetry; they do not receive authorization headers or request bodies.

## Timeout and cancellation

Configure a client-wide `timeoutMs` or override it per call. Pass an `AbortSignal` to `execute` or `stream` to cancel work. Timeout and caller cancellation are mapped to `RuntimeOSTimeoutError` and `RuntimeOSAbortError` respectively.

## Streaming

`stream()` returns an async iterable of parsed Server-Sent Events. JSON `data` payloads are decoded as JSON; non-JSON payloads remain strings. Cancellation is supported through `AbortSignal`.

```ts
const controller = new AbortController();
for await (const event of runtime.stream(request, { signal: controller.signal })) {
  consume(event);
}
```

## Error handling

HTTP and network failures are normalized as `RuntimeOSClientError` with `code`, optional `status`, `requestId`, `retryable`, and `details`. Retry policy remains the calling application's responsibility; the SDK does not automatically retry non-idempotent execution requests.

## Compatibility

The SDK forwards the canonical request unchanged, including additive v1.1 contract selection fields. Omitting `contractVersion` and `selection` retains the gateway's legacy automatic-routing behavior. The SDK is transport-only: authentication/authorization decisions remain server-side.
