import { describe, expect, it } from "vitest";
import {
  StaticCapabilityAccessPolicyProvider,
  type CapabilityAccessRule,
} from "../src/capability-access-policy.js";

const principal = {
  principalId: "app-1",
  principalType: "application" as const,
  tenant: { organizationId: "org-1", workspaceId: "ws-1", projectId: "project-1" },
};
const baseline: CapabilityAccessRule = {
  organizationId: "org-1",
  principalType: "application",
  allowedCapabilities: [
    "structured_output",
    "tool_calling",
    "streaming",
    "vision_input",
    "input_image",
  ],
  maxReasoningDepth: "deep",
  maxContextTokens: 64_000,
};

describe("StaticCapabilityAccessPolicyProvider", () => {
  it("requires a tenant baseline and denies when none applies", () => {
    const provider = new StaticCapabilityAccessPolicyProvider([]);
    expect(provider.areCapabilitiesAllowed(principal, { capabilities: [] })).toBe(false);
  });

  it("allows only capabilities explicitly granted by the tenant baseline", () => {
    const provider = new StaticCapabilityAccessPolicyProvider([baseline]);
    expect(provider.areCapabilitiesAllowed(principal, { capabilities: ["tool_calling"] })).toBe(
      true,
    );
    expect(provider.areCapabilitiesAllowed(principal, { capabilities: ["embeddings"] })).toBe(
      false,
    );
  });

  it("intersects principal and role rules so narrower rules cannot widen access", () => {
    const provider = new StaticCapabilityAccessPolicyProvider([
      baseline,
      {
        organizationId: "org-1",
        principalType: "application",
        principalId: "app-1",
        allowedCapabilities: ["structured_output"],
      },
    ]);
    expect(
      provider.areCapabilitiesAllowed(principal, { capabilities: ["structured_output"] }),
    ).toBe(true);
    expect(provider.areCapabilitiesAllowed(principal, { capabilities: ["tool_calling"] })).toBe(
      false,
    );
  });

  it("narrows human access by role without granting application roles", () => {
    const user = {
      principalId: "user-1",
      principalType: "user" as const,
      role: "member" as const,
      tenant: { organizationId: "org-1", workspaceId: "ws-1" },
    };
    const provider = new StaticCapabilityAccessPolicyProvider([
      {
        organizationId: "org-1",
        principalType: "user",
        allowedCapabilities: ["structured_output", "tool_calling"],
      },
      {
        organizationId: "org-1",
        principalType: "user",
        role: "member",
        allowedCapabilities: ["structured_output"],
      },
    ]);
    expect(provider.areCapabilitiesAllowed(user, { capabilities: ["structured_output"] })).toBe(
      true,
    );
    expect(provider.areCapabilitiesAllowed(user, { capabilities: ["tool_calling"] })).toBe(false);
  });

  it("applies explicit deny rules regardless of broader grants", () => {
    const provider = new StaticCapabilityAccessPolicyProvider([
      baseline,
      {
        organizationId: "org-1",
        principalType: "application",
        principalId: "app-1",
        allowedCapabilities: ["tool_calling", "structured_output"],
        deniedCapabilities: ["tool_calling"],
      },
    ]);
    expect(provider.areCapabilitiesAllowed(principal, { capabilities: ["tool_calling"] })).toBe(
      false,
    );
    expect(
      provider.areCapabilitiesAllowed(principal, { capabilities: ["structured_output"] }),
    ).toBe(true);
  });

  it("does not apply sibling workspace or project grants", () => {
    const provider = new StaticCapabilityAccessPolicyProvider([
      { ...baseline, workspaceId: "ws-other" },
      { ...baseline, workspaceId: "ws-1", projectId: "project-other" },
    ]);
    expect(provider.areCapabilitiesAllowed(principal, { capabilities: [] })).toBe(false);
  });

  it("enforces reasoning-depth and context-window ceilings", () => {
    const provider = new StaticCapabilityAccessPolicyProvider([
      { ...baseline, maxReasoningDepth: "moderate", maxContextTokens: 8_192 },
    ]);
    expect(
      provider.areCapabilitiesAllowed(principal, {
        capabilities: [],
        reasoningDepth: "moderate",
        minContextTokens: 8_192,
      }),
    ).toBe(true);
    expect(
      provider.areCapabilitiesAllowed(principal, { capabilities: [], reasoningDepth: "deep" }),
    ).toBe(false);
    expect(
      provider.areCapabilitiesAllowed(principal, { capabilities: [], minContextTokens: 16_384 }),
    ).toBe(false);
  });

  it("rejects ambiguous, duplicate, malformed and application-role rules", () => {
    expect(
      () =>
        new StaticCapabilityAccessPolicyProvider([
          { ...baseline, role: "member", principalId: "app-1" },
        ]),
    ).toThrow(/both role and principalId/);
    expect(
      () => new StaticCapabilityAccessPolicyProvider([{ ...baseline, role: "member" }]),
    ).toThrow(/cannot target a human role/);
    expect(
      () =>
        new StaticCapabilityAccessPolicyProvider([
          { ...baseline, allowedCapabilities: ["tool_calling", "tool_calling"] },
        ]),
    ).toThrow(/duplicates/);
    expect(
      () => new StaticCapabilityAccessPolicyProvider([{ ...baseline, projectId: "project-1" }]),
    ).toThrow(/requires workspaceId/);
  });
});
