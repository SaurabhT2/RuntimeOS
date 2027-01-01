import type { ModelDescriptor } from "./model-descriptor.js";

/**
 * architecture Â§14.3's illustrative seed table, expressed as full
 * `ModelDescriptor` records. architecture Â§14.3 is explicit that "exact
 * model identifiers are deliberately left as configuration, not hardcoded
 * in this spec" â€” the original placeholder `modelId` values
 * (`"groq-fast-extraction-v1"` etc.) reflected that intent but were never
 * resolvable against a real provider, which is why the first production
 * boot 404'd against Groq.
 *
 * The three `providerId: "groq"` entries below have been refreshed to
 * real, currently-supported Groq production model IDs (see
 * https://console.groq.com/docs/models), confirmed reachable with a live
 * Groq API key. `nvidia-nim` entries are unchanged â€” this refresh is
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
 * assert specific routing outcomes (which prov¶»§q«^