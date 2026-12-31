import { describe, expect, it } from "vitest";
import {
  BACKOFF_STRATEGIES,
  CREDENTIAL_SCOPES,
  ConfigError,
  DEFAULT_GATEWAY_CONFIG,
  EnvConfigSource,
  FileConfigSource,
  InMemoryConfigSource,
  PostgresVersionedConfigStore,
  ROUTING_STRATEGIES,
  gatewayConfigSchema,
  loadConfig,
  routingOverrideSchema,
  watchConfig,
} from "../src/index.js";

describe("@ai-gateway/config public exports", () => {
  it("exposes schema, constants, errors, sources, loader and durable store", () => {
    expect(gatewayConfigSchema.safeParse(DEFAULT_GATEWAY_CONFIG).success).toBe(true);
    expect(routingOverrideSchema).toBeDefined();
    expect(CREDENTIAL_SCOPES.length).toBeGreaterThan(0);
    expect(ROUTING_STRATEGIES.length).toBeGreaterThan(0);
    expect(BACKOFF_STRATEGIES.length).toBeGreaterThan(0);
    expect(new ConfigError("invalid")).toBeInstanceOf(Error);
    expect(new EnvConfigSource()).toBeInstanceOf(EnvConfigSource);
    expect(new FileConfigSource("runtimeos.config.json")).toBeInstanceOf(FileConfigSource);
    expect(new InMemoryConfigSource(DEFAULT_GATEWAY_CONFIG)).toBeInstanceOf(InMemoryConfigSource);
    expect(PostgresVersionedConfigStore).toBeTypeOf("function");
    expect(loadConfig).toBeTypeOf("function");
    expect(watchConfig).toBeTypeOf("function");
  });
});
