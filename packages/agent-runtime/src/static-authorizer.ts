import type { AgentTask } from "@ai-gateway/agent-orchestration";
import type { AgentManifest } from "@ai-gateway/agent-registry";
import type { PolicyAuthorizationContext } from "@ai-gateway/policy-engine";
import { AgentExecutionRuntimeError, type AgentTaskAuthorization } from "./runtime.js";

export interface AgentTaskAccessRule {
  readonly organizationId: string;
  readonly workspaceId: string;
  readonly principalId: string;
  readonly principalType: "user" | "application";
  readonly agentId: string;
  readonly agentVersion?: string;
  readonly allowedCapabilities: readonly string[];
}

export interface StaticAgentTaskAuthorizerOptions {
  readonly policyVersion: string;
  readonly rules: readonly AgentTaskAccessRule[];
}

/**
 * Default-deny, exact-scope Control Plane authorizer for agent task dispatch.
 * Rules are immutable snapshots; a task receives only its requested
 * capabilities, never the rule's broader allow-list.
 */
export class StaticAgentTaskAuthorizer {
  private readonly policyVersion: string;
  private readonly rules: readonly AgentTaskAccessRule[];

  constructor(options: StaticAgentTaskAuthorizerOptions) {
    if (!options.policyVersion.trim()) {
      throw new AgentExecutionRuntimeError("AGENT_POLICY_VERSION_REQUIRED", "Agent task policy version is required.");
    }
    const keys = new Set<string>();
    for (const rule of options.rules) {
      if (
        !rule.organizationId.trim() ||
        !rule.workspaceId.trim() ||
        !rule.principalId.trim() ||
        !rule.agentId.trim() ||
        !["user", "application"].includes(rule.principalType) ||
        !Array.isArray(rule.allowedCapabilities) ||
        rule.allowedCapabilities.length === 0 ||
        rule.allowedCapabilities.some((capability) => !capability.trim()) ||
        new Set(rule.allowedCapabilities).size !== rule.allowedCapabilities.length
      ) {
        throw new AgentExecutionRuntimeError("AGENT_POLICY_RULE_INVALID", "Agent task access rule is malformed.");
      }
      if (rule.agentVersion !== undefined && !/^\d+\.\d+\.\d+$/.test(rule.agentVersion)) {
        throw new AgentExecutionRuntimeError("AGENT_POLICY_RULE_INVALID", "Agent task policy version constraint must use semantic versioning.");
      }
      const key = [
        rule.organizationId,
        rule.workspaceId,
        rule.principalId,
        rule.principalType,
        rule.agentId,
        rule.agentVersion ?? "*",
      ].join("\u0000");
      if (keys.has(key)) {
        throw new AgentExecutionRuntimeError("AGENT_POLICY_RULE_DUPLICATE", "Duplicate agent task access rule.");
      }
      keys.add(key);
    }
    this.policyVersion = options.policyVersion;
    this.rules = Object.freeze(options.rules.map((rule) => Object.freeze({
      ...rule,
      allowedCapabilities: Object.freeze([...rule.allowedCapabilities]),
    })));
  }

  async authorize(input: {
    readonly task: AgentTask;
    readonly manifest: AgentManifest;
    readonly principal: PolicyAuthorizationContext;
    readonly signal: AbortSignal;
  }): Promise<AgentTaskAuthorization> {
    if (input.signal.aborted) {
      throw new AgentExecutionRuntimeError("TASK_CANCELLED", "Agent task authorization was cancelled.");
    }
    const { task, manifest, principal } = input;
    if (manifest.id !== task.agentId || manifest.version !== task.agentVersion) {
      throw new AgentExecutionRuntimeError("AGENT_VERSION_UNAVAILABLE", "Agent manifest changed before task authorization.");
    }
    const rule = this.rules.find((candidate) =>
      candidate.organizationId === principal.tenant.organizationId &&
      candidate.workspaceId === principal.tenant.workspaceId &&
      candidate.principalId === principal.principalId &&
      candidate.principalType === principal.principalType &&
      candidate.agentId === task.agentId &&
      (candidate.agentVersion === undefined || candidate.agentVersion === task.agentVersion),
    );
    if (!rule || task.requiredCapabilities.some((capability) => !rule.allowedCapabilities.includes(capability))) {
      throw new AgentExecutionRuntimeError(
        "CAPABILITY_AUTHORIZATION_DENIED",
        "No active Control Plane grant covers this principal, scope, agent and requested capabilities.",
      );
    }
    return {
      authorizedCapabilities: [...task.requiredCapabilities],
      policyVersion: this.policyVersion,
    };
  }
}
