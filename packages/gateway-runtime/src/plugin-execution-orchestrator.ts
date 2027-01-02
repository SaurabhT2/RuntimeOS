import {
  GatewayError,
  type ExecuteRequest,
  type ExecuteResponse,
  type StreamChunk,
} from "@ai-gateway/core-contracts";
import type { ExecutionOrchestrator } from "@ai-gateway/orchestrator";
import type { PolicyAuthorizationContext } from "@ai-gateway/policy-engine";
import type { PluginHost } from "@ai-gateway/plugin-system";

/**
 * Decorates the shared orchestrator with governed plugin hooks. Streaming
 * remains pass-through because the frozen plugin contract has no stream hook.
 */
export class PluginExecutionOrchestrator implements ExecutionOrchestrator {
  constructor(
    private readonly inner: ExecutionOrchestrator,
    private readonly plugins: PluginHost,
  ) {}

  async execute(
    request: ExecuteRequest,
    authorization?: PolicyAuthorizationContext,
    signal?: AbortSignal,
  ): Promise<ExecuteResponse> {
    const identity = {
      organizationId: request.tenant.organizationId,
      workspaceId: request.tenant.workspaceId,
      projectId: request.tenant.projectId,
      applicationId: request.tenant.applicationId,
      userId: request.tenant.userId,
      requestId: request.requestId,
      correlationId: request.correlationId,
    };
    const transformed = await this.plugins.runOnRequest(request);
    if (
      transformed.tenant.organizationId !== identity.organizationId ||
      transformed.tenant.workspaceId !== identity.workspaceId ||
      transformed.tenant.projectId !== identity.projectId ||
      transformed.tenant.applicationId !== identity.applicationId ||
      transformed.tenant.userId !== identity.userId ||
      transformed.requestId !== identity.requestId ||
      transformed.correlationId !== identity.correlationId
    ) {
      throw new GatewayError(
        "FORBIDDEN",
        "Plugin attempted to modify immutable execution identity or tenant scope.",
        false,
        { reason: "plugin_identity_mutation" },
      );
    }
    const response = await this.inner.execute(transformed, authorization, signal);
    return this.plugins.runOnResponse(response);
  }

  executeStream(
    request: ExecuteRequest,
    authorization?: PolicyAuthorizationContext,
  ): AsyncGenerator<StreamChunk, void, void> {
    return this.inner.executeStream(request, authorization);
  }

  cancel(requestId: string): void {
    this.inner.cancel(requestId);
  }
}
