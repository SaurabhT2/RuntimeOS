import { isGatewayError } from "@ai-gateway/core-contracts";
import {
  createGatewayError,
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
  /** Defaults to `"mistral"`. O¶»§q«^