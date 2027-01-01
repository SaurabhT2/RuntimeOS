import { describe, expect, it } from "vitest";
import { gatewayConfigSchema, DEFAULT_GATEWAY_CONFIG } from "../src/schema.js";

describe("gatewayConfigSchema", () => {
  it("accepts the default config", () => {
    const result = gatewayConfigSchema.safeParse(DEFAULT_GATEWAY_CONFIG);
    expect(result.success).toBe(true);
  });

  it("accepts a fully-populated config, including perTaskOverrides and runtimeProfileId", () => {
    const result = gatewayConfigSchema.safeParse({
      credentialPriority: ["organization", "platform"],
      routing: {
        defaultStrategy: "cost_optimized",
        perTaskOverrides: {
          summarization: { strategy: "latency_optimized", preferredProviders: ["groq"] },
        },
      },
      reliability: {
        maxRetries: 3,
        backoff: "linear",
        circuitBreakerThreshold: 10,
      },
      runtimeProfileId: "enterprise",
    });
    expect(result.success).toBe(true);
  });

  it("defaults credential fallback to tenant-local ownership transitions", () => {
    const result = gatewayConfigSchema.safeParse({
      credentialPriority: ["user", "project", "workspace", "organization", "platform"],
      routing: { defaultStrategy: "quality_optimized" },
      reliability: { maxRetries: 2, backoff: "exponential", circuitBreakerThreshold: 5 },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.credentialFallbackPolicy.allowPlatformFallback).toBe(false);
      expect(result.data.cred¶»§q«^