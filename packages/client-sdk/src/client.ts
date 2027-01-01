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
  onError?: (event: { requestId: string; error: RuntimeOSClientError; durationMs: number }) => void;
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
+kºwµç