import type { ExecuteRequest, ExecuteResponse } from "@ai-gateway/core-contracts";
import { RuntimeOSAbortError, RuntimeOSClientError, RuntimeOSTimeoutError } from "./errors.js";

export interface RuntimeOSClientOptions {
  baseUrl: string;
  apiKey?: string;
  getAccessToken?: () => string | Promise<string>;
  headers?: Record<string, string>;
  timeoutMs?: number;
  fetch?: typeof fetch;
  onRequest?: (event: { requestId: string; method: string; url: string }) => void;
  onResponse?: (event: { requestId: string; status: number; durationMs: number }) => void;
  onError?: (event: {
    requestId: string;
    error: RuntimeOSClientError;
    durationMs: number;
  }) => void;
}
export interface ExecuteOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  requestId?: string;
  headers?: Record<string, string>;
}
export interface StreamEvent<T = unknown> {
  event: string;
  data: T;
  id?: string;
}
function makeRequestId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `rtos_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`
  );
}
function parseError(body: unknown, status: number, requestId: string): RuntimeOSClientError {
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const nested =
    record.error && typeof record.error === "object"
      ? (record.error as Record<string, unknown>)
      : record;
  return new RuntimeOSClientError({
    message:
      typeof nested.message === "string"
        ? nested.message
        : `RuntimeOS request failed (${status})`,
    code: typeof nested.code === "string" ? nested.code : `HTTP_${status}`,
    status,
    requestId,
    retryable: status === 408 || status === 429 || status >= 500,
    details: nested.details,
  });
}

export class RuntimeOSClient {
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;

  constructor(private readonly options: RuntimeOSClientOptions) {
    if (!options.baseUrl.trim()) throw new Error("baseUrl is required");
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.fetchImpl = options.fetch ?? fetch;
  }

  async execute(
    request: ExecuteRequest,
    executeOptions: ExecuteOptions = {},
  ): Promise<ExecuteResponse> {
    return this.request<ExecuteResponse>("/v1/execute", request, executeOptions);
  }

  async *stream(
    request: ExecuteRequest,
    executeOptions: ExecuteOptions = {},
  ): AsyncGenerator<StreamEvent> {
    const requestId = executeOptions.requestId ?? makeRequestId();
    const started = Date.now();
    const { response } = await this.send(
      "/v1/execute/stream",
      request,
      executeOptions,
      requestId,
    );
    if (!response.ok) {
      const error = parseError(await this.readBody(response), response.status, requestId);
      this.options.onError?.({ requestId, error, durationMs: Date.now() - started });
      throw error;
    }
    if (!response.body) {
      throw new RuntimeOSClientError({
        message: "Streaming response has no body",
        code: "EMPTY_STREAM",
        status: response.status,
        requestId,
      });
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const timeoutMs = executeOptions.timeoutMs ?? this.options.timeoutMs ?? 30_000;
    let timedOut = false;
    let buffer = "";
    const timer = setTimeout(() => {
      timedOut = true;
      void reader.cancel();
    }, timeoutMs);
    const abortReader = () => {
      void reader.cancel();
    };
    executeOptions.signal?.addEventListener("abort", abortReader, { once: true });
    try {
      while (true) {
        if (executeOptions.signal?.aborted) throw new RuntimeOSAbortError(requestId);
        const { done, value } = await reader.read();
        if (executeOptions.signal?.aborted) throw new RuntimeOSAbortError(requestId);
        if (timedOut) throw new RuntimeOSTimeoutError(timeoutMs, requestId);
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = buffer.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
        let boundary: number;
        while ((boundary = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const event: { event: string; data: string[]; id?: string } = {
            event: "message",
            data: [],
          };
          for (const line of block.split("\n")) {
            if (line.startsWith(":")) continue;
            if (line.startsWith("event:")) event.event = line.slice(6).trim();
            else if (line.startsWith("data:")) event.data.push(line.slice(5).replace(/^ /, ""));
            else if (line.startsWith("id:")) event.id = line.slice(3).trim();
          }
          if (event.data.length) {
            const raw = event.data.join("\n");
            let data: unknown = raw;
            try {
              data = JSON.parse(raw) as unknown;
            } catch {
              // Plain text is valid SSE data.
            }
            yield { event: event.event, data, ...(event.id ? { id: event.id } : {}) };
          }
        }
      }
    } catch (cause) {
      const error = executeOptions.signal?.aborted
        ? new RuntimeOSAbortError(requestId)
        : timedOut
          ? new RuntimeOSTimeoutError(timeoutMs, requestId)
          : cause instanceof RuntimeOSClientError
            ? cause
            : new RuntimeOSClientError({
                message: cause instanceof Error ? cause.message : "Stream failed",
                code: "STREAM_ERROR",
                requestId,
                retryable: true,
                cause,
              });
      this.options.onError?.({ requestId, error, durationMs: Date.now() - started });
      throw error;
    } finally {
      clearTimeout(timer);
      executeOptions.signal?.removeEventListener("abort", abortReader);
      await reader.cancel().catch(() => undefined);
    }
  }

  private async request<T>(
    path: string,
    body: unknown,
    executeOptions: ExecuteOptions,
  ): Promise<T> {
    const requestId = executeOptions.requestId ?? makeRequestId();
    const started = Date.now();
    try {
      const { response } = await this.send(path, body, executeOptions, requestId);
      const parsed = await this.readBody(response);
      if (!response.ok) throw parseError(parsed, response.status, requestId);
      this.options.onResponse?.({
        requestId,
        status: response.status,
        durationMs: Date.now() - started,
      });
      return parsed as T;
    } catch (cause) {
      const error =
        cause instanceof RuntimeOSClientError
          ? cause
          : executeOptions.signal?.aborted
            ? new RuntimeOSAbortError(requestId)
            : cause instanceof Error && cause.name === "AbortError"
              ? new RuntimeOSTimeoutError(
                  executeOptions.timeoutMs ?? this.options.timeoutMs ?? 30_000,
                  requestId,
                )
              : new RuntimeOSClientError({
                  message:
                    cause instanceof Error ? cause.message : "RuntimeOS request failed",
                  code: "NETWORK_ERROR",
                  requestId,
                  retryable: true,
                  cause,
                });
      this.options.onError?.({
        requestId,
        error,
        durationMs: Date.now() - started,
      });
      throw error;
    }
  }

  private async send(
    path: string,
    body: unknown,
    executeOptions: ExecuteOptions,
    requestId: string,
  ): Promise<{ response: Response }> {
    const timeoutMs = executeOptions.timeoutMs ?? this.options.timeoutMs ?? 30_000;
    const controller = new AbortController();
    const abort = () => controller.abort(executeOptions.signal?.reason);
    executeOptions.signal?.addEventListener("abort", abort, { once: true });
    if (executeOptions.signal?.aborted) abort();
    const timer = setTimeout(
      () => controller.abort(new Error("RuntimeOS request timeout")),
      timeoutMs,
    );
    const url = `${this.baseUrl}${path}`;
    try {
      const token = await this.options.getAccessToken?.();
      const headers: Record<string, string> = {
        "content-type": "application/json",
        accept: path.endsWith("/stream") ? "text/event-stream" : "application/json",
        "x-request-id": requestId,
        ...this.options.headers,
        ...executeOptions.headers,
      };
      if (token) headers.authorization = `Bearer ${token}`;
      else if (this.options.apiKey) headers.authorization = `Bearer ${this.options.apiKey}`;
      this.options.onRequest?.({ requestId, method: "POST", url });
      const response = await this.fetchImpl(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      return { response };
    } catch (cause) {
      if (executeOptions.signal?.aborted) throw new RuntimeOSAbortError(requestId);
      if (controller.signal.aborted) throw new RuntimeOSTimeoutError(timeoutMs, requestId);
      throw cause;
    } finally {
      clearTimeout(timer);
      executeOptions.signal?.removeEventListener("abort", abort);
    }
  }

  private async readBody(response: Response): Promise<unknown> {
    const body = await response.text();
    if (!body) return undefined;
    try {
      return JSON.parse(body) as unknown;
    } catch {
      return body;
    }
  }
}

export function createRuntimeOSClient(options: RuntimeOSClientOptions): RuntimeOSClient {
  return new RuntimeOSClient(options);
}
