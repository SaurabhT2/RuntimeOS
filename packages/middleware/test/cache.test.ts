import { describe, expect, it } from "vitest";
import type { ExecuteRequest, ExecuteResponse } from "@ai-gateway/core-contracts";
import { CacheMiddleware } from "../src/cache.js";
import type { AuthContext } from "../src/types.js";
import { fakeTelemetry } from "./fixtures.js";

function req(overrides: Partial<ExecuteRequest> = {}): ExecuteRequest {
  return {
    task: "summarization",
    input: { text: "hello" },
    tenant: { organizationId: "org-1", workspaceId: "ws-1" },
    ...overrides,
  };
}

function res(overrides: Partial<ExecuteResponse> = {}): ExecuteResponse {
  return {
    requestId: "r1",
    output: { text: "cached answer" },
    usage: { inputTokens: 1, outputTokens: 1, estimatedCostUsd: 0 },
    execution: {
      providerId: "groq",
      modelClass: "fast-extraction",
      latencyMs: 10,
      retries: 0,
      failedOver: false,
    },
    finishReason: "stop",
    ...overrides,
  };
}

describe("CacheMiddleware", async () => {
  it("misses on an empty cache", async () => {
    const cache = new CacheMiddleware({ telemetry: fakeTelemetry() });
    expect(await cache.get(req())).toBeUndefined();
  });

  it("hits after set() for an identical request", async () => {
    const cache = new CacheMiddleware({ telemetry: fakeTelemetry() });
    await cache.set(req(), res());
    expect(await cache.get(req())).toEqual(res());
  });

  it("misses for a request with different input", async () => {
    const cache = new CacheMiddleware({ telemetry: fakeTelemetry() });
    await cache.set(req({ input: { text: "hello" } }), res());
    expect(await cache.get(req({ input: { text: "goodbye" } }))).toBeUndefined();
  });

  it("isolates cache entries by tenant scope by default (architecture §20.4)", async () => {
    const cache = new CacheMiddleware({ telemetry: fakeTelemetry() });
    await cache.set(req({ tenant: { organizationId: "org-1" } }), res());
    expect(await cache.get(req({ tenant: { organizationId: "org-2" } }))).toBeUndefined();
  });

  it("does not collide tenant scopes when identifiers contain delimiters", async () => {
    const cache = new CacheMiddleware({ telemetry: fakeTelemetry() });
    const tenantA = { organizationId: "org:a", workspaceId: "ws:b" };
    const tenantB = { organizationId: "org", workspaceId: "a:ws:b" };
    await cache.set(req({ tenant: tenantA }), res());
    expect(await cache.get(req({ tenant: tenantB }))).toBeUndefined();
  });

  it("shares cache entries across tenants when includeTenantInKey is false", async () => {
    const cache = new CacheMiddleware({ telemetry: fakeTelemetry(), includeTenantInKey: false });
    await cache.set(req({ tenant: { organizationId: "org-1" } }), res());
    expect(await cache.get(req({ tenant: { organizationId: "org-2" } }))).toEqual(res());
  });

  it("isolates cached responses between application principals in the same tenant", async () => {
    const cache = new CacheMiddleware({ telemetry: fakeTelemetry() });
    const request = req();
    const appA: AuthContext = {
      tenant: request.tenant,
      principalId: "application-a",
      principalType: "application",
      permissions: ["inference.execute", "credential.resolve"],
      keyId: "key-a",
    };
    const appB: AuthContext = { ...appA, principalId: "application-b", keyId: "key-b" };

    await cache.set(request, res({ output: { text: "app A private result" } }), appA);
    expect(await cache.get(request, appA)).toMatchObject({
      output: { text: "app A private result" },
    });
    expect(await cache.get(request, appB)).toBeUndefined();
  });

  it("keeps a durable principal cache stable across key rotation", async () => {
    const cache = new CacheMiddleware({ telemetry: fakeTelemetry() });
    const request = req();
    const firstKey: AuthContext = {
      tenant: request.tenant,
      principalId: "application-a",
      principalType: "application",
      permissions: ["inference.execute", "credential.resolve"],
      keyId: "old-key",
    };
    const rotatedKey: AuthContext = { ...firstKey, keyId: "new-key" };
    await cache.set(request, res(), firstKey);
    expect(await cache.get(request, rotatedKey)).toEqual(res());
  });

  it("expires an entry after its TTL elapses", async () => {
    let now = 0;
    const cache = new CacheMiddleware({ telemetry: fakeTelemetry(), ttlMs: 1000, now: () => now });
    await cache.set(req(), res());
    now = 500;
    expect(await cache.get(req())).toEqual(res());
    now = 1001;
    expect(await cache.get(req())).toBeUndefined();
  });

  it("never caches a streaming request — set() is a no-op and get() always misses", async () => {
    const cache = new CacheMiddleware({ telemetry: fakeTelemetry() });
    const streamingReq = req({ constraints: { streaming: true } });
    await cache.set(streamingReq, res());
    expect(await cache.get(streamingReq)).toBeUndefined();
  });

  it("clear() evicts every entry", async () => {
    const cache = new CacheMiddleware({ telemetry: fakeTelemetry() });
    await cache.set(req(), res());
    await cache.clear();
    expect(await cache.get(req())).toBeUndefined();
  });

  it("treats requests differing only in requestId/correlationId/preferences as the same cache entry", async () => {
    const cache = new CacheMiddleware({ telemetry: fakeTelemetry() });
    await cache.set(req({ requestId: "a", preferences: { prioritize: "cost" } }), res());
    expect(
      await cache.get(req({ requestId: "b", preferences: { prioritize: "latency" } })),
    ).toEqual(res());
  });
});

it("fails open when configured Redis is unavailable because cache is only an optimization", async () => {
  const redis = {
    get: async () => {
      throw new Error("redis unavailable");
    },
    set: async () => {
      throw new Error("redis unavailable");
    },
  } as never;
  const cache = new CacheMiddleware({ telemetry: fakeTelemetry(), redis });
  expect(await cache.get(req())).toBeUndefined();
  await expect(cache.set(req(), res())).resolves.toBeUndefined();
});
