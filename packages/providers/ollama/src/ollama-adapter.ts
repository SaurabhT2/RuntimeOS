import { isGatewayError, type ExecuteResponse, type ToolCall } from "@ai-gateway/core-contracts";
import type {
  EmbeddingProviderAdapter,
  NormalizedEmbeddingRequest,
  NormalizedEmbeddingResult,
} from "@ai-gateway/provider-sdk";
import {
  createGatewayError,
  createProviderAbortContext,
  type CostEstimate,
  type NormalizedChunk,
  type NormalizedInvocation,
  type NormalizedResult,
  type ProviderAdapter,
  type ProviderCapabilities,
  type ProviderHealthSnapshot,
  type ScopedCredential,
} from "@ai-gateway/provider-sdk";

export interface OllamaPricing {
  inputPer1kTokensUsd: number;
  outputPer1kTokensUsd: number;
}
export interface OllamaAdapterOptions {
  id?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  capabilities?: Partial<ProviderCapabilities>;
  pricing?: OllamaPricing;
}
interface OllamaMessage {
  role: string;
  content: string;
  tool_calls?: Array<{ function: { name: string; arguments: Record<string, unknown> | string } }>;
}
interface OllamaChatResponse {
  message?: OllamaMessage;
  done?: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
}
const DEFAULT_CAPABILITIES: ProviderCapabilities = {
  supportsStreaming: true,
  supportsJsonMode: true,
  supportsToolCalling: true,
  supportsSystemMessages: true,
  maxContextTokens: 32768,
  rateLimits: {},
};
const DEFAULT_PRICING: OllamaPricing = { inputPer1kTokensUsd: 0, outputPer1kTokensUsd: 0 };
function assertCredential(cred: ScopedCredential): void {
  if (!cred.key)
    throw createGatewayError(
      "CREDENTIAL_INVALID",
      "Ollama adapter received an empty credential key.",
    );
}
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}
function mapHttpError(status: number, body: string) {
  const detail = `Ollama HTTP ${status}: ${body.slice(0, 500)}`;
  if (status === 401 || status === 403) return createGatewayError("CREDENTIAL_INVALID", detail);
  if (status === 429) return createGatewayError("RATE_LIMITED", detail);
  if (status === 400 || status === 404 || status === 422)
    return createGatewayError("INVALID_SCHEMA", detail);
  return createGatewayError("INTERNAL_ERROR", detail);
}
function mapFinishReason(reason: string | undefined): ExecuteResponse["finishReason"] {
  return reason === "length" ? "length" : "stop";
}
function toOllamaBody(req: NormalizedInvocation, stream: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: req.modelId,
    messages: req.messages.map((m) => ({
      role: m.role,
      content: m.content,
      ...(m.name ? { name: m.name } : {}),
    })),
    stream,
    options: { temperature: req.temperature, num_predict: req.maxOutputTokens },
  };
  if (req.responseFormat?.type === "json") body.format = req.responseFormat.schema ?? "json";
  if (req.tools?.length)
    body.tools = req.tools.map((tool) => ({
      type: "function",
      function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    }));
  return body;
}
function toToolCalls(calls: OllamaMessage["tool_calls"]): ToolCall[] | undefined {
  return calls?.map((call, index) => ({
    id: `ollama-tool-${index}`,
    name: call.function.name,
    arguments:
      typeof call.function.arguments === "string"
        ? call.function.arguments
        : JSON.stringify(call.function.arguments),
  }));
}

export class OllamaAdapter implements ProviderAdapter, EmbeddingProviderAdapter {
  readonly id: string;
  readonly capabilities: ProviderCapabilities;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly pricing: OllamaPricing;
  constructor(options: OllamaAdapterOptions = {}) {
    this.id = options.id ?? "ollama";
    this.baseUrl = (options.baseUrl ?? "http://127.0.0.1:11434").replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.capabilities = { ...DEFAULT_CAPABILITIES, ...options.capabilities };
    this.pricing = options.pricing ?? DEFAULT_PRICING;
  }
  async embed(
    req: NormalizedEmbeddingRequest,
    cred: ScopedCredential,
    signal?: AbortSignal,
  ): Promise<NormalizedEmbeddingResult> {
    if (!req.input.length || req.input.some((item) => !item.trim())) {
      throw createGatewayError("INVALID_SCHEMA", "Embedding input must contain non-empty text.");
    }
    const abortContext = createProviderAbortContext(req.timeoutMs, signal);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/api/embed`, {
        method: "POST",
        headers: this.headers(cred),
        body: JSON.stringify({ model: req.modelId, input: req.input, truncate: false }),
        signal: abortContext.signal,
      });
      if (!response.ok) throw mapHttpError(response.status, await response.text());
      const payload = (await response.json()) as { embeddings?: unknown; error?: string };
      if (payload.error) throw createGatewayError("INTERNAL_ERROR", payload.error);
      if (!Array.isArray(payload.embeddings) || payload.embeddings.length !== req.input.length) {
        throw createGatewayError(
          "INVALID_SCHEMA",
          "Ollama returned an unexpected embedding batch.",
        );
      }
      const vectors: number[][] = [];
      let dimensions: number | undefined;
      for (const vector of payload.embeddings) {
        if (!Array.isArray(vector) || vector.length === 0) {
          throw createGatewayError(
            "INVALID_SCHEMA",
            "Ollama returned an invalid embedding vector.",
          );
        }
        const values = vector.map(Number);
        if (!values.every(Number.isFinite)) {
          throw createGatewayError(
            "INVALID_SCHEMA",
            "Ollama returned a non-finite embedding value.",
          );
        }
        if (dimensions !== undefined && values.length !== dimensions) {
          throw createGatewayError(
            "INVALID_SCHEMA",
            "Ollama returned inconsistent embedding dimensions.",
          );
        }
        dimensions = values.length;
        vectors.push(values);
      }
      return { embeddings: vectors, dimensions: dimensions! };
    } catch (error) {
      if (abortContext.cancelled()) {
        throw createGatewayError("CANCELLED", "Provider request was cancelled.");
      }
      if (abortContext.timedOut() || isAbortError(error)) {
        throw createGatewayError("TIMEOUT", `Exceeded timeoutMs=${req.timeoutMs}`);
      }
      if (isGatewayError(error)) throw error;
      throw createGatewayError(
        "INTERNAL_ERROR",
        `Ollama embedding request failed: ${errorMessage(error)}`,
      );
    } finally {
      abortContext.cleanup();
    }
  }

  async invoke(
    req: NormalizedInvocation,
    cred: ScopedCredential,
    signal?: AbortSignal,
  ): Promise<NormalizedResult> {
    assertCredential(cred);
    const abortContext = createProviderAbortContext(req.timeoutMs, signal);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: this.headers(cred),
        body: JSON.stringify(toOllamaBody(req, false)),
        signal: abortContext.signal,
      });
      if (!response.ok) throw mapHttpError(response.status, await response.text());
      const result = (await response.json()) as OllamaChatResponse;
      if (result.error) throw createGatewayError("INTERNAL_ERROR", result.error);
      return {
        text: result.message?.content ?? undefined,
        toolCalls: toToolCalls(result.message?.tool_calls),
        usage: { inputTokens: result.prompt_eval_count ?? 0, outputTokens: result.eval_count ?? 0 },
        finishReason: mapFinishReason(result.done_reason),
        raw: result,
      };
    } catch (error) {
      if (abortContext.cancelled())
        throw createGatewayError("CANCELLED", "Provider request was cancelled.");
      if (abortContext.timedOut() || isAbortError(error))
        throw createGatewayError("TIMEOUT", `Exceeded timeoutMs=${req.timeoutMs}`);
      if (isGatewayError(error)) throw error;
      throw createGatewayError("INTERNAL_ERROR", `Ollama request failed: ${errorMessage(error)}`);
    } finally {
      abortContext.cleanup();
    }
  }
  async *invokeStream(
    req: NormalizedInvocation,
    cred: ScopedCredential,
    signal?: AbortSignal,
  ): AsyncIterable<NormalizedChunk> {
    assertCredential(cred);
    const abortContext = createProviderAbortContext(req.timeoutMs, signal);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: this.headers(cred),
        body: JSON.stringify(toOllamaBody(req, true)),
        signal: abortContext.signal,
      });
      if (!response.ok) throw mapHttpError(response.status, await response.text());
      if (!response.body)
        throw createGatewayError("INTERNAL_ERROR", "Ollama streaming response had no body.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let terminal = false;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let newline: number;
          while ((newline = buffer.indexOf("\n")) !== -1) {
            const line = buffer.slice(0, newline).trim();
            buffer = buffer.slice(newline + 1);
            if (!line) continue;
            let event: OllamaChatResponse;
            try {
              event = JSON.parse(line) as OllamaChatResponse;
            } catch {
              throw createGatewayError("INTERNAL_ERROR", "Received malformed NDJSON from Ollama.");
            }
            if (event.error) throw createGatewayError("INTERNAL_ERROR", event.error);
            if (event.message?.content)
              yield { delta: { text: event.message.content }, done: false };
            if (event.message?.tool_calls?.length)
              yield {
                delta: { toolCallDelta: toToolCalls(event.message.tool_calls) },
                done: false,
              };
            if (event.done) {
              terminal = true;
              yield {
                delta: {},
                done: true,
                finishReason: mapFinishReason(event.done_reason),
                usage: {
                  inputTokens: event.prompt_eval_count ?? 0,
                  outputTokens: event.eval_count ?? 0,
                },
              };
            }
          }
        }
      } finally {
        reader.releaseLock();
      }
      if (!terminal)
        throw createGatewayError("INTERNAL_ERROR", "Ollama stream ended without a terminal event.");
    } catch (error) {
      if (abortContext.cancelled())
        throw createGatewayError("CANCELLED", "Provider request was cancelled.");
      if (abortContext.timedOut() || isAbortError(error))
        throw createGatewayError("TIMEOUT", `Exceeded timeoutMs=${req.timeoutMs}`);
      if (isGatewayError(error)) throw error;
      throw createGatewayError("INTERNAL_ERROR", `Ollama stream failed: ${errorMessage(error)}`);
    } finally {
      abortContext.abort();
      abortContext.cleanup();
    }
  }
  async healthCheck(cred: ScopedCredential): Promise<ProviderHealthSnapshot> {
    const startedAt = Date.now();
    try {
      assertCredential(cred);
      const response = await this.fetchImpl(`${this.baseUrl}/api/tags`, {
        method: "GET",
        headers: this.headers(cred),
      });
      if (!response.ok) throw mapHttpError(response.status, await response.text());
      return {
        providerId: this.id,
        healthy: true,
        latencyMs: Date.now() - startedAt,
        lastCheckedAt: new Date().toISOString(),
        consecutiveFailures: 0,
      };
    } catch (error) {
      return {
        providerId: this.id,
        healthy: false,
        lastCheckedAt: new Date().toISOString(),
        consecutiveFailures: 1,
        message: isGatewayError(error) ? error.message : errorMessage(error),
      };
    }
  }
  estimateCost(req: NormalizedInvocation): CostEstimate {
    const estimatedInputTokens = Math.max(
      1,
      Math.round(req.messages.reduce((sum, m) => sum + m.content.length, 0) / 4),
    );
    const estimatedOutputTokens = req.maxOutputTokens > 0 ? req.maxOutputTokens : 256;
    return {
      estimatedInputTokens,
      estimatedOutputTokens,
      estimatedCostUsd:
        (estimatedInputTokens / 1000) * this.pricing.inputPer1kTokensUsd +
        (estimatedOutputTokens / 1000) * this.pricing.outputPer1kTokensUsd,
    };
  }
  private headers(cred: ScopedCredential): Record<string, string> {
    return {
      "Content-Type": "application/json",
      ...(cred.key ? { Authorization: `Bearer ${cred.key}` } : {}),
    };
  }
}
