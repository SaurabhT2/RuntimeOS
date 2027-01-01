import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { executeResponseSchema, finishReasonSchema, toolCallSchema } from "../src/response.js";

function loadFixture(name: string): unknown {
  const path = fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, "utf-8"));
}

describe("executeResponseSchema", () => {
  it("parses the hand-written valid ExecuteResponse fixture", () => {
    const fixture = loadFixture("execute-response.valid.json");
    expect(executeResponseSchema.safeParse(fixture).success).toBe(true);
  });

  it("parses a response containing a tool call and json output", () => {
    const fixture = loadFixture("execute-response.with-tool-call.json");
    expect(executeResponseSchema.safeParse(fixture).success).toBe(true);
  });

  it("rejects a response with a negative token count", () => {
    const fixture = loadFixture("execute-response.valid.json") as Record<string, unknown>;
    const invalid = {
      ...fixture,
      usage: { ...(fixture.usage as object), inputTokens: -5 },
    };
    expect(executeResponseSchema.safeParse(invalid).success).toBe(false);
  });

  it("rejects a response with an invalid finishReason", () => {
    const fixture = loadFixture("execute-response.valid.json") as Record<string, unknown>;
    const invalid = { ...fixture, finishReason: "timeout" };
    expect(executeResponseSchema.safeParse(invalid).success).toBe(false);
  });

  it("rejects a response missing execution.providerId", () => {
    const fixture = loadFixture("execute-response.valid.json") as Record<string, unknown>;
    const { providerId: _omit, ...rest } = fixture.execution as Record<string, unknown>;
    const invalid = { ...fixture, execution: rest };
    expect(executeResponseSchema.safeParse(invalid).success).toBe(false);
  });
});

describe("toolCallSchema", () => {
  it("parses a valid tool call", () => {
    expect(
      toolCallSchema.safeParse({ id: "call_1", name: "lookup", arguments: "{}" }).success,
    ).toBe(true);
  });

  it("rejects a tool call with an empty name", () => {
    expect(toolCallSchema.safeParse({ id: "call_1", name: "", arguments: "{}" }).success).toBe(
      false,
    );
  });
});

describe("finishReasonSchema", () => {
  it.each(["stop", "length", "content_filter", "tool_call", "cancelled"])("accepts %s", (value) => {
    expect(finishReasonSchema.safeParse(value).success).toBe(true);
  });

  it("rejects an unrecognized finish reason", () => {
    expect(finishReasonSchema.safeParse("exploded").success).toBe(false);
  });
});

describe("versioned route-selection response metadata", () => {
  it("accepts an auditable selected provider/model decision", () => {
    const fixture = loadFixture("execute-response.valid.json") as Record<string, unknown>;
    const parsed = executeResponseSchema.safeParse({
      ...fixture,
      contractVersion: "1.1",
      selection: {
        mode: "pinned",
        requestedProviderId: "openai",
        requestedModelId: "gpt-4.1",
        selectedProviderId: "openai",
        selectedModelId: "gpt-4.1",
        decisionReason: "explicit_pin_eligible",
      },
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects incomplete selected-route metadata", () => {
    const fixture = loadFixture("execute-response.valid.json") as Record<string, unknown>;
    expect(
      executeResponseSchema.safeParse({
        ...fixture,
        selection: { mode: "pinned", selectedProviderId: "openai" },
      }).success,
    ).toBe(false);
  });
});

describe("explicit model selection response metadata", () => {
  it("accepts distinct requested model ID and model alias metadata", () => {
    const response = {
      requestId: "req-selection",
      output: { text: "ok" },
      usage: { inputTokens: 1, outputTokens: 1, estimatedCostUsd: 0 },
      execution: {
        providerId: "ollama",
        modelClass: "fast-extraction",
        latencyMs: 1,
        retries: 0,
        failedOver: false,
      },
      selection: {
        mode: "pinned",
        requestedProviderId: "ollama",
        requestedModelAlias: "qwen-7b",
        selectedProviderId: "ollama",
        selectedModelId: "qwen2.5:7b",
        decisionReason: "approved_provider_model_pin",
      },
      finishReason: "stop",
    };
    expect(executeResponseSchema.safeParse(response).success).toBe(true);
  });
});
