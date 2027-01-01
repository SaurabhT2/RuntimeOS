import { describe, expect, it } from "vitest";
import type { ExecuteRequest } from "@ai-gateway/core-contracts";
import { DefaultModelRegistry, SEED_MODELS } from "@ai-gateway/model-registry";
import { DefaultHealthMonitor } from "@ai-gateway/reliability";
import { StaticCapabilityAccessPolicyProvider } from "../src/capability-access-policy.js";
import { DefaultPolicyEngine } from "../src/policy-engine.js";

const request = (): ExecuteRequest => ({
  task: "summarization",
  input: { text: "capability policy test" },
  tenant: { organizationId: "org-1", workspaceId: "ws-1", projectId: "project-1" },
});
const authorization = {
  principalId: "app-1",
  principalType: "application" as const,
  keyId: "key-1",
  tenant: { organizationId: "org-1", workspaceId: "ws-1", projectId: "project-1" },
  authorizedActions: ["inference.execute", "credential.resolve"],
};
const engine = (
  rules: ConstructorParameters<typeof StaticCapabilityAccessPolicyProvider>[0],
  required = true,
) =>
  new DefaultPolicyEngine({
    modelRegistry: new DefaultModelRegistry({ seed: SEED_MODELS }),
    healthMonitor: new DefaultHealthMonitor(),
    requireAuthorizationContext: true,
    capabilityAccessPolicyProvider: new StaticCapabilityAccessPolicyProvider(rules),
    requireCapabilityAccessPolicy: required,
  });

describe("R-20 capability access enforcement", () => {
  it("denies when the tenant capability baseline is missing", async () => {
    await expect(
      engine([]).selectExecutionPlan(request(), { authorization }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      details: { action: "capability.use", reason: "capability_not_allowlisted" },
    });
  });

  it("denies a requested capability even when the principal asks for it in request constraints", async () => {
    const req = { ...request(), constraints: { requiredSchema: { type: "object" } } };
    await expect(
      engine([
        {
          organizationId: "org-1",
          principalType: "application",
          allowedCapabilities: ["tool_calling", "streaming"],
        },
      ]).selectExecutionPlan(req, { authorization }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      details: { reason: "capability_not_allowlisted" },
    });
  });

  it("denies a strategy-resolved capability absent from the allowlist before model selection", async () => {
    await expect(
      engine([
        {
          organizationId: "org-1",
          principalType: "application",
          allowedCapabilities: ["structured_output"],
        },
      ]).selectExecutionPlan(request(), {
        authorization,
        strategyDecision: {
          requiredCapabilities: {
            structuredOutput: false,
            toolCalling: true,
            reasoningDepth: "deep",
            streamingPreferred: false,
            minContextTokens: 4_096,
            visionInput: true,
            inputModalities: ["image"],
          },
          executionProfile: {},
          optimizations: { cost: {}, prompt: {} },
        },
      }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      details: { reason: "capability_not_allowlisted" },
    });
  });

  it("resolves the capability registry even when the Strategy Layer is not supplied", async () => {
    const registryBacked = new DefaultPolicyEngine({
      modelRegistry: new DefaultModelRegistry({ seed: SEED_MODELS }),
      healthMonitor: new DefaultHealthMonitor(),
      requireAuthorizationContext: true,
      requireCapabilityAccessPolicy: true,
      capabilityAccessPolicyProvider: new StaticCapabilityAccessPolicyProvider([
        {
          organizationId: "org-1",
          principalType: "application",
          allowedCapabilities: ["structured_output"],
        },
      ]),
      capabilityResolver: {
        resolveCapabilities: async () => ({
          structuredOutput: false,
          toolCalling: false,
          reasoningDepth: "moderate",
          streamingPreferred: false,
          minContextTokens: 8_000,
          visionInput: true,
          inputModalities: ["image"],
        }),
      },
    });
    await expect(
      registryBacked.selectExecutionPlan(request(), { authorization }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      details: { reason: "capability_not_allowlisted" },
    });
  });

  it("fails closed when the capability registry has no mapping for a custom task", async () => {
    const missingMapping = new DefaultPolicyEngine({
      modelRegistry: new DefaultModelRegistry({ seed: SEED_MODELS }),
      healthMonitor: new DefaultHealthMonitor(),
      requireAuthorizationContext: true,
      requireCapabilityAccessPolicy: true,
      capabilityAccessPolicyProvider: new StaticCapabilityAccessPolicyProvider([
        { organizationId: "org-1", principalType: "application", allowedCapabilities: [] },
      ]),
      capabilityResolver: {
        resolveCapabilities: async () => {
          const error = new Error("unmapped");
          error.name = "CapabilityResolutionError";
          throw error;
        },
      },
    });
    await expect(
      missingMapping.selectExecutionPlan(
        { ...request(), task: "custom_unmapped_task" },
        { authorization },
      ),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      details: { reason: "capability_mapping_missing" },
    });
  });

  it("requires a configured policy when enforcement is enabled", async () => {
    const missingPolicy = new DefaultPolicyEngine({
      modelRegistry: new DefaultModelRegistry({ seed: SEED_MODELS }),
      healthMonitor: new DefaultHealthMonitor(),
      requireAuthorizationContext: true,
      requireCapabilityAccessPolicy: true,
    });
    await expect(
      missingPolicy.selectExecutionPlan(request(), { authorization }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      details: { reason: "capability_access_policy_missing" },
    });
  });

  it("emits redacted capability allow and deny decisions", async () => {
    const decisions: Array<{ decision: string; reason: string; requestedCapabilityCount: number }> =
      [];
    const audited = new DefaultPolicyEngine({
      modelRegistry: new DefaultModelRegistry({ seed: SEED_MODELS }),
      healthMonitor: new DefaultHealthMonitor(),
      requireAuthorizationContext: true,
      requireCapabilityAccessPolicy: true,
      capabilityAccessPolicyProvider: new StaticCapabilityAccessPolicyProvider([
        {
          organizationId: "org-1",
          principalType: "application",
          allowedCapabilities: ["streaming"],
        },
      ]),
      onCapabilityAccessDecision: (decision) => decisions.push(decision),
    });
    await audited.selectExecutionPlan(request(), { authorization });
    const denied = new DefaultPolicyEngine({
      modelRegistry: new DefaultModelRegistry({ seed: SEED_MODELS }),
      healthMonitor: new DefaultHealthMonitor(),
      requireAuthorizationContext: true,
      requireCapabilityAccessPolicy: true,
      capabilityAccessPolicyProvider: new StaticCapabilityAccessPolicyProvider([
        { organizationId: "org-1", principalType: "application", allowedCapabilities: [] },
      ]),
      onCapabilityAccessDecision: (decision) => decisions.push(decision),
    });
    await expect(
      denied.selectExecutionPlan(
        { ...request(), constraints: { requiredSchema: { type: "object" } } },
        { authorization },
      ),
    ).rejects.toMatchObject({
      details: { reason: "capability_not_allowlisted" },
    });
    expect(decisions).toEqual([
      expect.objectContaining({ decision: "allow", reason: "authorized" }),
      expect.objectContaining({ decision: "deny", reason: "capability_not_allowlisted" }),
    ]);
  });

  it("allows a capability set explicitly granted by the tenant baseline", async () => {
    const plan = await engine([
      { organizationId: "org-1", principalType: "application", allowedCapabilities: ["streaming"] },
    ]).selectExecutionPlan(request(), { authorization });
    expect(plan.providerId).toBeTruthy();
  });
});
