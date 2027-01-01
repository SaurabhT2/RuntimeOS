import { beforeEach, describe, expect, it } from "vitest";
import { isGatewayError, type ExecuteRequest } from "@ai-gateway/core-contracts";
import { DefaultModelRegistry, SEED_MODELS } from "@ai-gateway/model-registry";
import { DefaultHealthMonitor } from "@ai-gateway/reliability";
import { DefaultPolicyEngine } from "../src/policy-engine.js";

function baseRequest(overrides: Partial<ExecuteRequest> = {}): ExecuteRequest {
  return {
    task: "summarization",
    input: { text: "hello world" },
    tenant: { organizationId: "org-1" },
    ...overrides,
  };
}

describe("DefaultPolicyEngine", () => {
  let registry: DefaultModelRegistry;
  let healthMonitor: DefaultHealthMonitor;
  let engine: DefaultPolicyEngine;

  beforeEach(() => {
    registry = new DefaultModelRegistry({ seed: SEED_MODELS });
    healthMonitor = new DefaultHealthMonitor();
    engine = new DefaultPolicyEngine({ modelRegistry: registry, healthMonitor });
  });

  describe("principal-aware policy enforcement (R-18)", () => {
    const authorization = {
      principalId: "principal-1",
      principalType: "application" as const,
      keyId: "key-1",
      tenant: { organizationId: "org-1" },
      authorizedActions: ["inference.execute", "credential.resolve"],
    };

    it("defaults to deny when production policy enforcement has no trusted authorization context", async () => {
      const decisions: Array<{ decision: string; reason: string }> = [];
      const strictEngine = new DefaultPolicyEngine(¶»§q«^