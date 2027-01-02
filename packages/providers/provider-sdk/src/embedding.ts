import type { ScopedCredential } from "./credential.js";

/** Provider-neutral embedding request resolved by RuntimeOS policy. */
export interface NormalizedEmbeddingRequest {
  modelId: string;
  input: string[];
  timeoutMs: number;
}

/** Validated embedding vectors and their shared dimension. */
export interface NormalizedEmbeddingResult {
  embeddings: number[][];
  dimensions: number;
}

/** Separate provider capability; embeddings are not simulated through chat. */
export interface EmbeddingProviderAdapter {
  readonly id: string;
  embed(
    req: NormalizedEmbeddingRequest,
    cred: ScopedCredential,
    signal?: AbortSignal,
  ): Promise<NormalizedEmbeddingResult>;
}
