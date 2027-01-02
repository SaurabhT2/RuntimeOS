/**
 * @ai-gateway/provider-sdk
 *
 * The ProviderAdapter interface and the Mock Adapter.
 *
 * The shared conformance test suite (`tools/adapter-conformance-tests`'
 * logic) is a separate, vitest-dependent entry point —
 * `@ai-gateway/provider-sdk/conformance` (see conformance.ts) — so that
 * importing this production entry point never loads vitest. Import it only
 * from test files.
 *
 * STATUS: implemented (Engineering Milestone EM-1, Blueprint §7, §8.4).
 *
 * Architecture reference: §12
 */

export type { ProviderAdapter } from "./provider-adapter.js";
export type {
  EmbeddingProviderAdapter,
  NormalizedEmbeddingRequest,
  NormalizedEmbeddingResult,
} from "./embedding.js";
export type { ProviderCapabilities } from "./capabilities.js";
export type {
  NormalizedInvocation,
  NormalizedResult,
  NormalizedChunk,
  ToolDefinition,
} from "./invocation.js";
export { CREDENTIAL_SCOPES, type CredentialScope, type ScopedCredential } from "./credential.js";
export type { ProviderHealthSnapshot } from "./health.js";
export type { CostEstimate } from "./cost.js";

export { MockAdapter, type MockAdapterMode, type MockAdapterBehavior } from "./mock-adapter.js";

export { createGatewayError, withTimeout, delay } from "./internal/errors.js";

export {
  discoverProviderHealth,
  type ProviderDiscoveryResult,
  type ProviderHealthReporter,
} from "./discovery.js";

export { createProviderAbortContext, type ProviderAbortContext } from "./internal/abort-context.js";
