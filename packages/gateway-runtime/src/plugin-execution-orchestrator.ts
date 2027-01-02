import type { ExecuteRequest, ExecuteResponse, StreamChunk } from "@ai-gateway/core-contracts";
import type { ExecutionOrchestrator, PolicyAuthorizationContext } from "@ai-gateway/orchestrator";
import type { PluginHost } from "@ai-gateway/plugin-system";

/** Decorates the shared orchestrator with governed plugin hooks. Streaming remains pass-through because the frozen plugin contract has no stream hook. */
export class PluginExecutionOrchestrator implements ExecutionOrchestrator {
  constructor(private readonly inner: ExecutionOrchestrator, private readonly plugins: PluginHost) {}

  async execute(request: ExecuteRequest, authorization?: PolicyAuthorizationContext, signal?: AbortSignal): Promise<ExecuteResponse> {
    const transformed = await this.plugins.runOnRequest(request);
    if (transformed.tenant.organizationId !== request.tenant.organizationId ||
      transformed.tenant.workspaceId !== request.tenant.workspaceId ||
      transformed.tenant.projectId !== request.tenant.projectId ||
      transformed.tenant.applicationId !== request.tenant.applicationId ||
      transformed.tenant.userId !== request.tenant.userId ||
      transformed.requestId !== request.requestId || transformed.correlationId !== request.correlationId) {
      throw new Error("Plugin attempted to modify immutable execution identity or tenant scope.");
    }
    const response = await this.inner.execute(transformed, authorization, signal);
    return this.plugins.runOnResponse(response);
  }

  executeStream(request: ExecuteRequest, authorization?: PolicyAuthorizationContext): AsyncGenerator<StreamChunk, void, void> {
    return this.inner.executeStream(request, authorization);
  }

  cancel(requestId: string): void { this.inner.cancel(requestId); }
}
