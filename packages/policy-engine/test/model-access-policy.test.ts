import { describe, expect, it } from "vitest";
import {
  StaticModelAccessPolicyProvider,
  type ModelAccessRule,
} from "../src/model-access-policy.js";

const model = { providerId: "ollama", modelId: "qwen2.5:7b" };
const principal = {
  principalId: "app-1",
  principalType: "application" as const,
  tenant: { organizationId: "org-1", workspaceId: "ws-1" },
};
const baseline: ModelAccessRule = {
  organizationId: "org-1",
  principalType: "application",
  allowedModels: [{ ...model, aliases: ["qwen-local"] }],
};

describe("StaticModelAccessPolicyProvider", () => {
  it("allows a model on the tenant baseline and requires explicit alias grants", () => {
    const provider = new StaticModelAccessPolicyProvider([baseline]);
    expect(provider.isModelAllowed(principal, model)).toBe(true);
    expect(provider.isModelAllowed(principal, model, "qwen-local")).toBe(true);
    expect(provider.isModelAllowed(principal, model, "unapproved-alias")).toBe(false);
  });

  it("denies by default when the tenant baseline is absent", () => {
    const provider = new StaticModelAccessPolicyProvider([]);
    expect(provider.isModelAllowed(principal, model)).toBe(false);
  });

  it("intersects tenant, role and principal rules so narrower rules cannot widen access", () => {
    const provider = new StaticModelAccessPolicyProvider([
      baseline,
      {
        organizationId: "org-1",
        principalType: "application",
        principalId: "app-1",
        allowedModels: [{ providerId: ¶»§q«^