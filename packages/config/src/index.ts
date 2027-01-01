/**
 * @ai-gateway/config
 *
 * Zod/JSON-schema validated configuration loader (GatewayConfig).
 *
 * STATUS: implemented (Engineering Milestone EM-1, Blueprint §7, §8.2).
 *
 * Architecture reference: §10.6
 */

export {
  gatewayConfigSchema,
  routingOverrideSchema,
  credentialFallbackPolicySchema,
  DEFAULT_CREDENTIAL_FALLBACK_POLICY_CONFIG,
  DEFAULT_GATEWAY_CONFIG,
  CREDENTIAL_SCOPES,
  ROUTING_STRATEGIES,
  BACKOFF_STRATEGIES,
  type GatewayConfig,
  type RoutingOverride,
  type CredentialScope,
  type CredentialFallbackPolicyConfig,
  type RoutingStrategy,
  type BackoffStrategy,
} from "./schema.js";

export { ConfigError } from "./errors.js";

export {
  EnvConfigSource,
  FileConfigSource,
  InMemoryConfigSource,
  type ConfigSource,
} from "./sources.js";

export { loadConfig, watchConfig, type ConfigWatchHandle } from "./loader.js";

export {
  PostgresVersionedConfigStore,
  type ConfigSqlExecutor,
  type ConfigVersion,
  type ConfigEvent,
} from "./postgres-config-store.js";
