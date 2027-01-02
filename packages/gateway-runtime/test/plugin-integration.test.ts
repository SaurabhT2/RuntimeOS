import { describe, expect, it, vi } from "vitest";
import type { ExecuteRequest, ExecuteResponse } from "@ai-gateway/core-contracts";
import type { ExecutionOrchestrator } from "@ai-gateway/orchestrator";
import { PluginHost } from "@ai-gateway/plugin-system";
import { PluginExecutionOrchestrator } from "../src/plugin-execution-orchestrator.js";
import { bootstrap as bootstrapRuntime } from "../src/bootstrap.js";
import { fakeAdapter, TEST_MODEL_SEED, testRuntimeConfig } from "../src/testing/fixtures.js";

function createRequest(): ExecuteRequest {
  return {
    contractVersion: "1.1",
    task: "summarization",
    input: { text: "original" },
    tenant: { organizationId: "org-1", workspaceId: "ws-1" },
    requestId: "request-1",
    correlationId: "correlation-1",
  };
}

function createResponse(): ExecuteResponse {
  return {
    requestId: "request-1",
    output: { text: "result" },
    finishReason: "stop",
    execution: {
      providerId: "test",
      modelId: "model",
      modelClass: "fast-extraction",
      latencyMs: 1,
    },
    selection: {
      mode: "automatic",
      selectedModelId: "model",
      selectedProviderId: "test",
    },
    usage: { inputTokens: 1, outputTokens: 1, estimatedCostUsd: 0 },
  } as unknown as ExecuteResponse;
}

async function* emptyStream() {}

describe("R-39 plugin integration", () => {
  it("decorates execution with request and response hooks", async () => {
    const host = new PluginHost({
      permissionGrants: {
        "input-normalizer": ["request:transform", "response:transform"],
      },
    });
    host.register({
      name: "input-normalizer",
      onRequest: async (req) => ({
        ...req,
        input: { text: "normalized" },
      }),
      onResponse: async (res) => ({
        ...res,
        output: { text: "plugin:" + res.output.text },
      }),
    });
    const inner = {
      execute: vi.fn(async (req: ExecuteRequest) => {
        expect(req.input.text).toBe("normalized");
        return createResponse();
      }),
      executeStream: vi.fn(emptyStream),
      cancel: vi.fn(),
    } as unknown as ExecutionOrchestrator;
    const decorated = new PluginExecutionOrchestrator(inner, host);
    const result = await decorated.execute(createRequest());
    expect(result.output.text).toBe("plugin:result");
    expect(inner.execute).toHaveBeenCalledOnce();
  });

  it("rejects a plugin attempt to rewrite tenant scope before execution", async () => {
    const host = new PluginHost({
      permissionGrants: { "scope-mutator": ["request:transform"] },
    });
    host.register({
      name: "scope-mutator",
      onRequest: async (req) => ({
        ...req,
        tenant: { organizationId: "other-org" },
      }),
    });
    const inner = {
      execute: vi.fn(),
      executeStream: vi.fn(emptyStream),
      cancel: vi.fn(),
    } as unknown as ExecutionOrchestrator;
    await expect(
      new PluginExecutionOrchestrator(inner, host).execute(createRequest()),
    ).rejects.toThrow(/immutable execution identity/);
    expect(inner.execute).not.toHaveBeenCalled();
  });

  it("loads plugins in shared bootstrap and notifies registered provider adapters", async () => {
    const providerObserved = vi.fn();
    const app = await bootstrapRuntime(testRuntimeConfig(), {
      adapters: [fakeAdapter({ id: "groq" }), fakeAdapter({ id: "nvidia-nim" })],
      modelRegistrySeed: TEST_MODEL_SEED,
      pluginSources: [
        () => ({ name: "provider-observer", onProviderRegistered: providerObserved }),
      ],
      pluginPermissions: { "provider-observer": ["provider:observe"] },
    });
    expect(app.pluginHost.get("provider-observer")).toBeDefined();
    expect(app.pluginLoadResult.loaded).toEqual(["provider-observer"]);
    expect(providerObserved).toHaveBeenCalledTimes(2);
  });
});
