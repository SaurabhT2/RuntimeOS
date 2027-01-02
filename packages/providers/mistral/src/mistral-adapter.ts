import { isGatewayError } from "@ai-gateway/core-contracts";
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
import { mapMistralHttpError } from "./http-errors.js";
import {
  fromMistralResponse,
  fromMistralStreamEvent,
  toMistralRequestBody,
  type MistralChatCompletionResponse,
} from "./openai-compat.js";
import { TokenBucketRateLimiter } from "./rate-limiter.js";
import { parseSseDataLines } from "./sse-parser.js";

/** Mistral API capabilities. Rate limits are intentionally unset because they vary by account and model; operators may configure them through capabilities. */
const DEFAULT_CAPABILITIES: ProviderCapabilities = {
  supportsStreaming: true,
  supportsJsonMode: true,
  supportsToolCalling: true,
  supportsSystemMessages: true,
  maxContextTokens: 256_000,
  rateLimits: {},
};

const DEFAULT_BASE_URL = "https://api.mistral.ai/v1";

export interface MistralPricing {
  inputPer1kTokensUsd: number;
  outputPer1kTokensUsd: number;
}

/** Default Mistral Small 4 pricing in USD per 1K tokens; operators can override for other models or account-specific pricing. */
const DEFAULT_PRICING: MistralPricing = {
  inputPer1kTokensUsd: 0.00015,
  outputPer1kTokensUsd: 0.0006,
};

export interface MistralAdapterOptions {
  /** Defaults to `"mistral"`. Overridable so a deployment could run two differently-configured Mistral adapter instances (e.g. distinct rate-limit tiers) side by side. */
  id?: string;
  baseUrl?: string;
  /** Injectable `fetch`, primarily a test seam (recorded/mocked HTTP responses, never live calls in CI — this package's README, Testing strategy). Defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
  capabilities?: Partial<ProviderCapabilities>;
  /** Injectable for testing; defaults to a real `TokenBucketRateLimiter` seeded from `capabilities.rateLimits`. */
  rateLimiter?: TokenBucketRateLimiter;
  pricing?: MistralPricing;
  /** Requests `stream_options: { include_usage: true }` so the terminal stream chunk carries real token usage. Defaults to `true`; set `false` if a future non-standard Mistral deployment rejects the field. */
  streamIncludeUsage?: boolean;
}

function assertCredential(cred: ScopedCredential): void {
  if (!cred.key) {
    throw createGatewayError(
      "CREDENTIAL_INVALID",
      "Mistral adapter received an empty credential key.",
    );
  }
}

/** A deliberately simple token estimate for the rate limiter/cost estimate — not billing-accurate, matching `provider-sdk`'s Mock Adapter's own documented approach. */
function estimateTokens(req: NormalizedInvocation): number {
  const chars = req.messages.reduce((sum, m) => sum + m.content.length, 0);
  return Math.max(1, Math.round(chars / 4)) + req.maxOutputTokens;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * `ProviderAdapter` for Mistral's OpenAI-compatible `/openai/v1/chat/completions`
 * endpoint (architecture §12.3). Talks to real HTTP by default; every
 * network/timeout/HTTP-error path is translated to a `GatewayError` before
 * it can escape this class (architecture §19.2, enforced in this
 * package's own conformance-suite run — see `test/mistral-adapter.test.ts`).
 */
export class MistralAdapter implements ProviderAdapter {
  readonly id: string;
  readonly capabilities: ProviderCapabilities;

  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly rateLimiter: TokenBucketRateLimiter;
  private readonly pricing: MistralPricing;
  private readonly streamIncludeUsage: boolean;

  constructor(options: MistralAdapterOptions = {}) {
    this.id = options.id ?? "mistral";
    this.capabilities = { ...DEFAULT_CAPABILITIES, ...options.capabilities };
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.pricing = options.pricing ?? DEFAULT_PRICING;
    this.streamIncludeUsage = options.streamIncludeUsage ?? true;
    this.rateLimiter =
      options.rateLimiter ??
      new TokenBucketRateLimiter({
        requestsPerMinute: this.capabilities.rateLimits.requestsPerMinute,
        tokensPerMinute: this.capabilities.rateLimits.tokensPerMinute,
      });
  }

  async invoke(req: NormalizedInvocation, cred: ScopedCredential, signal?: AbortSignal): Promise<NormalizedResult> {
    assertCredential(cred);
    await this.rateLimiter.acquire(estimateTokens(req), req.timeoutMs);

    const abortContext = createProviderAbortContext(req.timeoutMs, signal);

    try {
      const res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cred.key}`, "Content-Type": "application/json" },
        body: JSON.stringify(toMistralRequestBody({ ...req, stream: false }, false)),
        signal: abortContext.signal,
      });

      if (!res.ok) {
        throw mapMistralHttpError(res.status, await res.text());
      }

      const json = (await res.json()) as MistralChatCompletionResponse;
      return fromMistralResponse(json);
    } catch (error) {
      if (abortContext.cancelled()) throw createGatewayError("CANCELLED", "Provider request was cancelled.");
      if (abortContext.timedOut() || isAbortError(error))
        throw createGatewayError("TIMEOUT", "Exceeded timeoutMs=" + req.timeoutMs);
      if (isGatewayError(error)) throw error;
      throw createGatewayError("INTERNAL_ERROR", `Mistral request failed: ${errorMessage(error)}`);
    } finally {
      abortContext.abort();
      abortContext.cleanup();
    }
  }

  async *invokeStream(
    req: NormalizedInvocation,
    cred: ScopedCredential,
    signal?: AbortSignal,
  ): AsyncIterable<NormalizedChunk> {
    assertCredential(cred);
    await this.rateLimiter.acquire(estimateTokens(req), req.timeoutMs);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), req.timeoutMs);
    timer.unref?.();

    try {
      let res: Response;
      try {
        res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${cred.key}`, "Content-Type": "application/json" },
          body: JSON.stringify(
            toMistralRequestBody({ ...req, stream: true }, this.streamIncludeUsage),
          ),
          signal: controller.signal,
        });
      } catch (error) {
        if (abortContext.cancelled()) throw createGatewayError("CANCELLED", "Provider request was cancelled.");
        if (abortContext.timedOut() || isAbortError(error))
          throw createGatewayError("TIMEOUT", "Exceeded timeoutMs=" + req.timeoutMs);
        throw createGatewayError(
          "INTERNAL_ERROR",
          `Mistral streaming request failed: ${errorMessage(error)}`,
        );
      }

      if (!res.ok) {
        throw mapMistralHttpError(res.status, await res.text());
      }
      if (!res.body) {
        throw createGatewayError("INTERNAL_ERROR", "Mistral streaming response had no body.");
      }

      let sawTerminal = false;
      for await (const payload of parseSseDataLines(res.body)) {
        let event: MistralChatCompletionResponse;
        try {
          event = JSON.parse(payload) as MistralChatCompletionResponse;
        } catch {
          throw createGatewayError(
            "INTERNAL_ERROR",
            "Received a malformed SSE frame from Mistral.",
          );
        }
        const chunk = fromMistralStreamEvent(event);
        if (!chunk) continue;
        if (chunk.done) sawTerminal = true;
        yield chunk;
      }

      if (!sawTerminal) {
        // The stream ended (or was aborted) without a terminal chunk —
        // never let a truncated stream look like a clean completion
        // (architecture §19.2).
        throw createGatewayError(
          "INTERNAL_ERROR",
          "Mistral stream ended without a terminal chunk.",
        );
      }
    } catch (error) {
      if (abortContext.cancelled()) throw createGatewayError("CANCELLED", "Provider request was cancelled.");
        if (abortContext.timedOut() || isAbortError(error))
          throw createGatewayError("TIMEOUT", "Exceeded timeoutMs=" + req.timeoutMs);
      if (isGatewayError(error)) throw error;
      throw createGatewayError("INTERNAL_ERROR", `Mistral stream failed: ${errorMessage(error)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  async healthCheck(cred: ScopedCredential): Promise<ProviderHealthSnapshot> {
    const startedAt = Date.now();
    try {
      assertCredential(cred);
      const res = await this.fetchImpl(`${this.baseUrl}/models`, {
        method: "GET",
        headers: { Authorization: `Bearer ${cred.key}` },
      });
      if (!res.ok) {
        throw mapMistralHttpError(res.status, await res.text());
      }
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
    const estimatedCostUsd =
      (estimatedInputTokens / 1000) * this.pricing.inputPer1kTokensUsd +
      (estimatedOutputTokens / 1000) * this.pricing.outputPer1kTokensUsd;
    return { estimatedInputTokens, estimatedOutputTokens, estimatedCostUsd };
  }
}
