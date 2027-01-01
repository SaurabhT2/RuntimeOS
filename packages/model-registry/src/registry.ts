import type { ModelDescriptor, ModelQuery } from "./model-descriptor.js";
import type { ModelStore } from "./store/model-store.js";
import { InMemoryModelStore } from "./store/model-store.js";
import { TtlCache } from "./cache.js";

/** architecture Â§11, verbatim. */
export interface ModelRegistry {
  queryModels(filter: ModelQuery): Promise<ModelDescriptor[]>;
  getModel(providerId: string, modelId: string): Promise<ModelDescriptor | null>;
  /** config-driven, no redeploy (architecture Â§11's own comment on this method). */
  upsertModel(descriptor: ModelDescriptor): Promise<void>;
}

export interface DefaultModelRegistryOptions {
  store?: ModelStore;
  /** architecture Â§14.2's "short TTL" â€” defaults to 30s, short enough that a stale read self-heals quickly even if an invalidation event is ever missed. */
  cacheTtlMs?: number;
  seed?: ModelDescriptor[];
}

function matchesQuery(descriptor: ModelDescriptor, filter: ModelQuery): boolean {
  if (filter.providerId !== undefined && descriptor.providerId !== filter.providerId) {
    return false;
  }
  if (filter.modelClass !== undefined && descriptor.modelClass !== filter.modelClass) {
    return false;
  }
  const enabledOnly = filter.enabledOnly ?? true;
  if (enabledOnly && !descriptor.availability.enabled) {
    return false;
  }
  if (
    filter.minContextWindow !== undefined &&
    descriptor.capabilities.contextWindow < filter.minContextWindow
  ) {
    return false;
  }
  if (filter.requiresStructuredOutput && !d¶»§q«^