import type { ExecuteRequest, ExecuteResponse } from "@ai-gateway/core-contracts";
import {
  RuntimeOSAbortError,
  RuntimeOSClientError,
  RuntimeOSTimeoutError,
} from "./errors.js";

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
  const code = typeof nested.code === "string" ? nested.code : `HTTP_${status}`;
  const message =
    typeof nested.message === "string"
      ? nested.message
      : `RuntimeOS request failed (${status})`;
  return new RuntimeOSClientError({
    message,
    code,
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
    this.baseUrl = options.baseUrl.replace(/\\/+$/, "");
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
    const { response } = await this.send(
      "/v1/execute/stream",
      request,
      executeOptions,
      requestId,
    );
    if (!response.ok) {
      throw parseError(await this.readBody(response), response.status, requestId);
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
    const timer = setTimeout(() => {
      timedOut = true;
      void reader.cancel();
    }, timeoutMs);
    const abortReader = () => {
      void reader.cancel();
    };
    executeOptions.signal?.addEventListener("abort", abortReader, { once: true });
    let buffer = "";

    try {
      while (true) {
        if (executeOptions.signal?.aborted) throw new RuntimeOSAbortError(requestId);
        const { done, value } = await reader.read();
        if (executeOptions.signal?.aborted) throw new RuntimeOSAbortError(requestId);
        if (timedOut) throw new RuntimeOSTimeoutError(timeoutMs, requestId);
        if (done) break;

        buffer += decoder.decode(value, { stream: true }).replace(/\\r\\n/g, "\\n");
        let boundary: number;
        while ((boundary = buffer.indexOf("\\n\\n")) >= 0) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const event: { event: string; data: string[]; id?: string } = {
            event: "message",
            data: [],
          };
          for (const line of block.split("\\n")) {
            if (line.startsWith("event:")) event.event = line.slice(6).trim();
            else if (line.startsWith("data:")) event.data.push(line.slice(5).trimStart());
            else if (line.startsWith("id:")) event.id = line.slice(3).trim();
          }
          if (event.data.length) {
            const raw = event.data.join("\\n");
            let data: unknown = raw;
            try {
              data = JSON.parse(raw) as unknown;
            } catch {
              // Plain-text SSE data is valid.
            }
            yield { event: event.event, data, ...(event.id ? { id: event.id } : {}) };
          }
        }
      }
    } catch (error) {
      if (executeOptions.signal?.aborted) throw new RuntimeOSAbortError(requestId);
      if (timedOut) throw new RuntimeOSTimeoutError(timeoutMs, requestId);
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
      this.options.onResponse?.({
        requestId,
        status: response.status,
        durationMs: Date.now() - started,
      });
      const parsed = await this.readBody(response);
      if (!response.ok) throw parseError(parsed, response.status, requestId);
      return parsed as T;
    } catch (error) {
      const normalized =
        error instanceof RuntimeOSClientError
          ? error
          : executeOptions.signal?.aborted
            ? new RuntimeOSAbortError(requestId)
            : error instanceof Error && error.name === "AbortError"
              ? new RuntimeOSTimeoutError(
                  executeOptions.timeoutMs ?? this.options.timeoutMs ?? 30_000,
                  requestId,
                )
              : new RuntimeOSClientError({
                  message: error instanceof Error ? error.message : "RuntimeOS request failed",
                  code: "NETWORK_ERROR",
                  requestId,
                  retryable: true,
                  cause: error,
                });
      this.options.onError?.({
        requestId,
        error: normalized,
        durationMs: Date.now() - started,
      });
      throw normalized;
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
    } catch (error) {
      if (executeOptions.signal?.aborted) throw new RuntimeOSAbortError(requestId);
      if (controller.signal.aborted) throw new RuntimeOSTimeoutError(timeoutMs, requestId);
      throw error;
    } finally {
      clearTimeout(timer);
      executeOptions.signal?.removeEventListener("abort", abort);
    }
  }

  private async readBody(response: Response): Promise<unknown> {
    const text = await response.text();
    if (!text) return undefined;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }
}

export function createRuntimeOSClient(options: RuntimeOSClientOptions): RuntimeOSClient {
  return new RuntimeOSClient(options);
}
