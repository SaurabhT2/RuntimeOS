import type { ModelDescriptor } from "./model-descriptor.js";

/**
 * architecture §14.3's illustrative seed table, expressed as full
 * `ModelDescriptor` records. architecture §14.3 is explicit that "exact
 * model identifiers are deliberately left as configuration, not hardcoded
 * in this spec" — the original placeholder `modelId` values
 * (`"groq-fast-extraction-v1"` etc.) reflected that intent but were never
 * resolvable against a real provider, which is why the first production
 * boot 404'd against Groq.
 *
 * The three `providerId: "groq"` entries below have been refreshed to
 * real, currently-supported Groq production model IDs (see
 * https://console.groq.com/docs/models), confirmed reachable with a live
 * Groq API key. `nvidia-nim` entries are unchanged — this refresh is
 * scoped to the Groq 404 only. `modelClass` and capability flags are
 * preserved unchanged so routing semantics don't shift; `contextWindow`
 * and `performance.tokensPerSecond` have been updated to each model's
 * real, documented values (neither feeds `policy-engine`'s scoring).
 * `performance.p50LatencyMs`/`p99LatencyMs`, `cost`, and
 * `availability.rateLimits` are deliberately left at their original
 * illustrative figures rather than Groq's real numbers:
 * `packages/policy-engine`'s model scorer keys directly off
 * `p50LatencyMs`, `cost.outputPer1kTokensUsd`, and
 * `rateLimits.requestsPerMinute`, and several of its existing tests
 * assert specific routing outcomes (which provider wins under a cost
 * preference, which wins a close soft-preference tiebreak) that depend
 * on today's exact values for those fields. Swapping in real figures
 * shifted those outcomes, which would be a routing-semantics change this
 * fix is explicitly scoped to avoid — real production latency/cost/
 * rate-limit figures are a follow-up operator/config concern, not part
 * of this defect fix.
 */
export const SEED_MODELS: ModelDescriptor[] = [
  {
    providerId: "groq",
    modelId: "llama-3.1-8b-instant",
    modelClass: "fast-extraction",
    capabilities: {
      modalities: { input: ["text" as const], output: ["text" as const] },
      embeddings: { supported: false },
      contextWindow: 131_072,
      structuredOutput: true,
      streaming: true,
      toolCalling: false,
      reasoningDepth: "shallow",
      creativityScore: 0.2,
    },
    performance: { p50LatencyMs: 180, p99LatencyMs: 420, tokensPerSecond: 560 },
    cost: { inputPer1kTokensUsd: 0, outputPer1kTokensUsd: 0, tier: "free" },
    availability: { enabled: true, rateLimits: { requestsPerMinute: 30, tokensPerMinute: 6000 } },
  },
  {
    providerId: "groq",
    modelId: "llama-3.3-70b-versatile",
    modelClass: "complex-reasoning",
    capabilities: {
      modalities: { input: ["text" as const], output: ["text" as const] },
      embeddings: { supported: false },
      contextWindow: 131_072,
      structuredOutput: true,
      streaming: true,
      toolCalling: true,
      reasoningDepth: "deep",
      creativityScore: 0.4,
    },
    performance: { p50LatencyMs: 650, p99LatencyMs: 1800, tokensPerSecond: 280 },
    cost: { inputPer1kTokensUsd: 0, outputPer1kTokensUsd: 0, tier: "free" },
    availability: { enabled: true, rateLimits: { requestsPerMinute: 30, tokensPerMinute: 6000 } },
  },
  {
    providerId: "groq",
    modelId: "openai/gpt-oss-20b",
    modelClass: "creative",
    capabilities: {
      modalities: { input: ["text" as const], output: ["text" as const] },
      embeddings: { supported: false },
      contextWindow: 131_072,
      structuredOutput: false,
      streaming: true,
      toolCalling: false,
      reasoningDepth: "moderate",
      creativityScore: 0.9,
    },
    performance: { p50LatencyMs: 300, p99LatencyMs: 700, tokensPerSecond: 1000 },
    cost: { inputPer1kTokensUsd: 0, outputPer1kTokensUsd: 0, tier: "free" },
    availability: { enabled: true, rateLimits: { requestsPerMinute: 30, tokensPerMinute: 6000 } },
  },
  {
    providerId: "nvidia-nim",
    modelId: "nim-fast-extraction-v1",
    modelClass: "fast-extraction",
    capabilities: {
      modalities: { input: ["text" as const], output: ["text" as const] },
      embeddings: { supported: false },
      contextWindow: 32_000,
      structuredOutput: true,
      streaming: true,
      toolCalling: true,
      reasoningDepth: "shallow",
      creativityScore: 0.2,
    },
    performance: { p50LatencyMs: 220, p99LatencyMs: 500, tokensPerSecond: 240 },
    cost: { inputPer1kTokensUsd: 0.05, outputPer1kTokensUsd: 0.08, tier: "paid" },
    availability: { enabled: true, rateLimits: { requestsPerMinute: 60, tokensPerMinute: 60_000 } },
  },
  {
    providerId: "nvidia-nim",
    modelId: "nim-complex-reasoning-v1",
    modelClass: "complex-reasoning",
    capabilities: {
      modalities: { input: ["text" as const], output: ["text" as const] },
      embeddings: { supported: false },
      contextWindow: 128_000,
      structuredOutput: true,
      streaming: true,
      toolCalling: true,
      reasoningDepth: "deep",
      creativityScore: 0.5,
    },
    performance: { p50LatencyMs: 700, p99LatencyMs: 1600, tokensPerSecond: 110 },
    cost: { inputPer1kTokensUsd: 0.15, outputPer1kTokensUsd: 0.3, tier: "paid" },
    availability: { enabled: true, rateLimits: { requestsPerMinute: 60, tokensPerMinute: 60_000 } },
  },

  // Local Qwen catalogue. Entries are intentionally disabled until an
  // operator confirms that the exact Ollama tag is installed and that the
  // host meets the conservative Q4_K_M memory envelope below. Runtime
  // memory figures are planning estimates; actual usage depends on context,
  // Ollama configuration and concurrent workloads.
  ...[
    {
      modelId: "qwen2.5:7b",
      alias: "qwen-7b",
      modelClass: "fast-extraction",
      parameterSizeB: 7,
      contextWindow: 32_768,
      reasoningDepth: "moderate" as const,
      toolCalling: true,
      minRamGb: 6,
      recommendedRamGb: 10,
      maxOutputTokens: 8192,
    },
    {
      modelId: "qwen2.5:14b",
      alias: "qwen-14b",
      modelClass: "complex-reasoning",
      parameterSizeB: 14,
      contextWindow: 32_768,
      reasoningDepth: "deep" as const,
      toolCalling: true,
      minRamGb: 12,
      recommendedRamGb: 20,
      maxOutputTokens: 8192,
    },
    {
      modelId: "qwen2.5:32b",
      alias: "qwen-32b",
      modelClass: "complex-reasoning",
      parameterSizeB: 32,
      contextWindow: 32_768,
      reasoningDepth: "deep" as const,
      toolCalling: true,
      minRamGb: 24,
      recommendedRamGb: 40,
      maxOutputTokens: 8192,
    },
    {
      modelId: "qwen2.5-coder:7b",
      alias: "qwen-coder-7b",
      modelClass: "code-generation",
      parameterSizeB: 7,
      contextWindow: 32_768,
      reasoningDepth: "moderate" as const,
      toolCalling: false,
      minRamGb: 6,
      recommendedRamGb: 10,
      maxOutputTokens: 8192,
    },
    {
      modelId: "qwen2.5-coder:14b",
      alias: "qwen-coder-14b",
      modelClass: "code-generation",
      parameterSizeB: 14,
      contextWindow: 32_768,
      reasoningDepth: "deep" as const,
      toolCalling: false,
      minRamGb: 12,
      recommendedRamGb: 20,
      maxOutputTokens: 8192,
    },
    {
      modelId: "qwen3:8b",
      alias: "qwen3-8b",
      modelClass: "complex-reasoning",
      parameterSizeB: 8,
      contextWindow: 32_768,
      reasoningDepth: "deep" as const,
      toolCalling: true,
      minRamGb: 8,
      recommendedRamGb: 12,
      maxOutputTokens: 8192,
    },
  ].map((model) => ({
    providerId: "ollama",
    modelId: model.modelId,
    modelClass: model.modelClass,
    aliases: [model.alias],
    parameters: {
      temperature: { min: 0, max: 2, default: 0.7 },
      topP: { min: 0, max: 1, default: 0.8 },
      topK: { min: 1, max: 100, default: 20 },
      repeatPenalty: { min: 0.5, max: 2, default: 1.05 },
      maxOutputTokens: model.maxOutputTokens,
    },
    runtimeConstraints: {
      runtime: "ollama" as const,
      parameterSizeB: model.parameterSizeB,
      quantization: "Q4_K_M",
      minRamGb: model.minRamGb,
      recommendedRamGb: model.recommendedRamGb,
      modalities: ["text" as const],
    },
    capabilities: {
      modalities: { input: ["text" as const], output: ["text" as const] },
      embeddings: { supported: false },
      contextWindow: model.contextWindow,
      structuredOutput: true,
      streaming: true,
      toolCalling: model.toolCalling,
      reasoningDepth: model.reasoningDepth,
      creativityScore: 0.6,
    },
    performance: { p50LatencyMs: 1200, p99LatencyMs: 5000, tokensPerSecond: 35 },
    cost: { inputPer1kTokensUsd: 0, outputPer1kTokensUsd: 0, tier: "free" as const },
    availability: {
      enabled: false,
      disabledReason:
        "Enable only after verifying the Ollama tag is installed and host capacity meets runtimeConstraints.",
      rateLimits: {},
    },
  })),
  {
    providerId: "mistral",
    modelId: "mistral-small-latest",
    modelClass: "fast-extraction",
    aliases: ["mistral-small"],
    parameters: {
      temperature: { min: 0, max: 1 },
      maxOutputTokens: 32_768,
    },
    capabilities: {
      modalities: { input: ["text" as const], output: ["text" as const] },
      embeddings: { supported: false },
      contextWindow: 262_144,
      structuredOutput: true,
      streaming: true,
      toolCalling: true,
      reasoningDepth: "moderate",
      creativityScore: 0.6,
    },
    performance: { p50LatencyMs: 1200, p99LatencyMs: 5000, tokensPerSecond: 80 },
    cost: { inputPer1kTokensUsd: 0.00015, outputPer1kTokensUsd: 0.0006, tier: "paid" },
    availability: {
      enabled: false,
      disabledReason:
        "Enable only after a Mistral credential is provisioned and model access is verified.",
      rateLimits: {},
    },
  },
];
