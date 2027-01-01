import { describe, expect, it } from "vitest";
import { isGatewayError, type ExecuteRequest } from "@ai-gateway/core-contracts";
import { DefaultModelRegistry, SEED_MODELS } from "@ai-gateway/model-registry";
import { DefaultHealthMonitor } from "@ai-gateway/reliability";
import { DefaultPolicyEngine } from "../src/policy-engine.js";
import { StaticModelAccessPolicyProvider } from "../src/model-access-policy.js";

const request = (selection?: ExecuteRequest["selection"]): ExecuteRequest => ({
  task: "summarization",
  input: { text: "model access policy test" },
  tenant: { organizationId: "org-1" },
  ...(selection ? { selection } : {}),
});
const auth = {
  principalId: "app-1",
  principalType: "application" as const,
  keyId: "key-1",
  tenant: { organizationId: "org-1" },
  authorizedActions: ["inference.execute", "credential.resolve"],
};

describe("R-19 model access enforcement", () => {
  const qwen = SEED_MODELS.find((item) => item.aliases?.includes("qwen-7b"));
  if (!qwen) throw new Error("R-19 test fixture requires the seeded qwen-7b model.");
  const enabledSeed = SEED_MODELS.map((item) =>
    item.modelId === qwen.modelId
      ? { ...item, availability: { ...item.availability, enabled: true } }
      : item,
  );
  const registry = new DefaultModelRegistry({ seed: enabledSeed });
  const healthMonitor = new DefaultHealthMonitor();

  it("allows an explicitly granted model alias for the authorized application", async () => {
    const engine = new DefaultPolicy¶»§q«^