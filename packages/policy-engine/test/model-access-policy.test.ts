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
    expect(new StaticModelAccessPolicyProvider([]).isModelAllowed(principal, model)).toBe(false);
  });
  it("intersects tenant and principal rules so narrower rules cannot widen access", () => {
    const provider = new StaticModelAccessPolicyProvider([
      baseline,
      {
        organizationId: "org-1",
        principalType: "application",
        principalId: "app-1",
        allowedModels: [{ providerId: "ollama", modelId: "llama3.1:8b" }],
      },
    ]);
    expect(provider.isModelAllowed(principal, model)).toBe(false);
  });
  it("applies human role rules only to the matching role", () => {
    const provider = new StaticModelAccessPolicyProvider([
      { ...baseline, principalType: "user" },
      {
        organizationId: "org-1",
        principalType: "user",
        role: "member",
        allowedModels: [{ providerId: "ollama", modelId: "llama3.1:8b" }],
      },
    ]);
    const user = { ...principal, principalType: "user" as const, role: "member" as const };
    expect(provider.isModelAllowed(user, model)).toBe(false);
    expect(provider.isModelAllowed({ ...user, role: "org_admin" }, model)).toBe(true);
  });
  it("does not match policies from another tenant or workspace", () => {
    const provider = new StaticModelAccessPolicyProvider([baseline]);
    expect(
      provider.isModelAllowed({ ...principal, tenant: { organizationId: "org-2" } }, model),
    ).toBe(false);
    expect(
      provider.isModelAllowed(
        { ...principal, tenant: { organizationId: "org-1", workspaceId: "ws-2" } },
        model,
      ),
    ).toBe(true);
  });
  it("rejects ambiguous or malformed rules", () => {
    expect(
      () =>
        new StaticModelAccessPolicyProvider([
          { ...baseline, role: "member", principalId: "app-1" },
        ]),
    ).toThrow(/both role and principalId/);
    expect(() => new StaticModelAccessPolicyProvider([{ ...baseline, projectId: "p-1" }])).toThrow(
      /requires workspaceId/,
    );
  });
});
