import type { ExecuteRequest, TaskType } from "@ai-gateway/core-contracts";
import type { ModelAccessPrincipal } from "./model-access-policy.js";

export const CAPABILITY_NAMES = [
  "structured_output",
  "tool_calling",
  "streaming",
  "vision_input",
  "audio_input",
  "embeddings",
  "input_text",
  "input_image",
  "input_audio",
  "input_video",
  "input_document",
  "output_text",
  "output_image",
  "output_audio",
  "output_video",
] as const;
export type CapabilityName = (typeof CAPABILITY_NAMES)[number];
export type CapabilityReasoningDepth = "shallow" | "moderate" | "deep";

export interface CapabilityAccessRule {
  organizationId: string;
  workspaceId?: string;
  projectId?: string;
  principalType: "user" | "application";
  role?: "org_admin" | "workspace_admin" | "member";
  principalId?: string;
  /** Explicit capabilities granted by this tenant, role or principal rule. */
  allowedCapabilities: CapabilityName[];
  /** Explicit deny overrides every applicable allow rule. */
  deniedCapabilities?: CapabilityName[];
  /** Optional ceiling; a deeper task requirement is denied. */
  maxReasoningDepth?: CapabilityReasoningDepth;
  /** Optional context-window ceiling; larger task requirements are denied. */
  maxContextTokens?: number;
}

export interface CapabilityAccessRequirement {
  capabilities: CapabilityName[];
  reasoningDepth?: CapabilityReasoningDepth;
  minContextTokens?: number;
}

/** Structural seam: policy-engine consumes the registry without depending on its package. */
export interface CapabilityResolver {
  resolveCapabilities(task: TaskType, req?: ExecuteRequest): Promise<unknown>;
}

export interface CapabilityRequirementFallback {
  requiresJsonMode: boolean;
  requiresToolCalling: boolean;
  requiresStreaming: boolean;
  minContextTokens?: number;
}

export function buildCapabilityAccessRequirement(
  fallback: CapabilityRequirementFallback,
  resolvedCapabilities: unknown,
): CapabilityAccessRequirement {
  const capabilities = new Set<CapabilityName>();
  if (fallback.requiresJsonMode) capabilities.add("structured_output");
  if (fallback.requiresToolCalling) capabilities.add("tool_calling");
  if (fallback.requiresStreaming) capabilities.add("streaming");

  let reasoningDepth: CapabilityReasoningDepth | undefined;
  let minContextTokens = fallback.minContextTokens;
  if (typeof resolvedCapabilities === "object" && resolvedCapabilities !== null) {
    const value = resolvedCapabilities as Record<string, unknown>;
    if (value.structuredOutput === true) capabilities.add("structured_output");
    if (value.toolCalling === true) capabilities.add("tool_calling");
    if (value.streamingPreferred === true) capabilities.add("streaming");
    if (value.visionInput === true) capabilities.add("vision_input");
    if (value.audioInput === true) capabilities.add("audio_input");
    if (value.embeddings === true) capabilities.add("embeddings");
    if (
      value.reasoningDepth === "shallow" ||
      value.reasoningDepth === "moderate" ||
      value.reasoningDepth === "deep"
    ) {
      reasoningDepth = value.reasoningDepth;
    }
    if (
      typeof value.minContextTokens === "number" &&
      Number.isSafeInteger(value.minContextTokens) &&
      value.minContextTokens >= 0
    ) {
      minContextTokens = Math.max(minContextTokens ?? 0, value.minContextTokens);
    }
    for (const [field, prefix] of [
      ["inputModalities", "input"],
      ["outputModalities", "output"],
    ] as const) {
      const values = value[field];
      if (Array.isArray(values)) {
        for (const modality of values) {
          if (typeof modality !== "string") continue;
          const capability = `${prefix}_${modality}` as CapabilityName;
          if (CAPABILITY_NAMES.includes(capability)) capabilities.add(capability);
        }
      }
    }
  }
  return {
    capabilities: [...capabilities],
    ...(reasoningDepth ? { reasoningDepth } : {}),
    ...(minContextTokens !== undefined ? { minContextTokens } : {}),
  };
}

export interface CapabilityAccessDecision {
  decision: "allow" | "deny";
  reason:
    | "authorized"
    | "capability_access_policy_missing"
    | "capability_mapping_missing"
    | "capability_not_allowlisted";
  principalType?: "user" | "application";
  keyId?: string;
  requestedCapabilityCount: number;
}

export interface CapabilityAccessPolicyProvider {
  areCapabilitiesAllowed(
    principal: ModelAccessPrincipal,
    requirement: CapabilityAccessRequirement,
  ): boolean;
}

const DEPTH: Record<CapabilityReasoningDepth, number> = { shallow: 0, moderate: 1, deep: 2 };

/**
 * Tenant baseline is mandatory. Applicable role/principal rules intersect
 * the baseline, so a narrower grant can only reduce access. Explicit denies
 * override all allows. Scope rules are inherited only down the tenant tree.
 */
export class StaticCapabilityAccessPolicyProvider implements CapabilityAccessPolicyProvider {
  constructor(private readonly rules: readonly CapabilityAccessRule[]) {
    for (const rule of rules) {
      if (!rule.organizationId.trim())
        throw new Error("Capability access rule requires organizationId.");
      if (rule.projectId && !rule.workspaceId)
        throw new Error("Project-scoped capability rule requires workspaceId.");
      if (rule.role && rule.principalId)
        throw new Error("Capability access rule cannot target both role and principalId.");
      if (rule.principalType === "application" && rule.role)
        throw new Error("Application capability rules cannot target a human role.");
      if (!Array.isArray(rule.allowedCapabilities))
        throw new Error("Capability access rule allowedCapabilities must be an array.");
      this.assertUnique(rule.allowedCapabilities, "allowedCapabilities");
      this.assertUnique(rule.deniedCapabilities ?? [], "deniedCapabilities");
      if (rule.allowedCapabilities.some((capability) => !CAPABILITY_NAMES.includes(capability)))
        throw new Error("Capability access rule contains an unknown allowed capability.");
      if (
        (rule.deniedCapabilities ?? []).some((capability) => !CAPABILITY_NAMES.includes(capability))
      )
        throw new Error("Capability access rule contains an unknown denied capability.");
      if (
        rule.maxContextTokens !== undefined &&
        (!Number.isSafeInteger(rule.maxContextTokens) || rule.maxContextTokens < 0)
      )
        throw new Error("Capability access maxContextTokens must be a non-negative safe integer.");
    }
  }

  areCapabilitiesAllowed(
    principal: ModelAccessPrincipal,
    requirement: CapabilityAccessRequirement,
  ): boolean {
    const applicable = this.rules.filter(
      (rule) =>
        rule.principalType === principal.principalType &&
        this.scopeContains(rule, principal.tenant) &&
        (!rule.role || rule.role === principal.role) &&
        (!rule.principalId || rule.principalId === principal.principalId),
    );
    const baselines = applicable.filter((rule) => !rule.role && !rule.principalId);
    if (baselines.length === 0) return false;

    const requested = new Set(requirement.capabilities);
    const denied = new Set(applicable.flatMap((rule) => rule.deniedCapabilities ?? []));
    if ([...requested].some((capability) => denied.has(capability))) return false;
    if (
      [...requested].some((capability) =>
        applicable.some((rule) => !rule.allowedCapabilities.includes(capability)),
      )
    )
      return false;

    if (
      requirement.reasoningDepth !== undefined &&
      applicable.some(
        (rule) =>
          rule.maxReasoningDepth !== undefined &&
          DEPTH[requirement.reasoningDepth!] > DEPTH[rule.maxReasoningDepth],
      )
    )
      return false;
    if (
      requirement.minContextTokens !== undefined &&
      applicable.some(
        (rule) =>
          rule.maxContextTokens !== undefined &&
          requirement.minContextTokens! > rule.maxContextTokens,
      )
    )
      return false;
    return true;
  }

  private scopeContains(
    rule: Pick<CapabilityAccessRule, "organizationId" | "workspaceId" | "projectId">,
    tenant: ModelAccessPrincipal["tenant"],
  ): boolean {
    if (rule.organizationId !== tenant.organizationId) return false;
    if (rule.workspaceId && rule.workspaceId !== tenant.workspaceId) return false;
    if (rule.projectId && rule.projectId !== tenant.projectId) return false;
    return true;
  }

  private assertUnique(values: readonly string[], field: string): void {
    if (new Set(values).size !== values.length)
      throw new Error(`Capability access rule ${field} contains duplicates.`);
  }
}
