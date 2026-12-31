import type { ExecuteRequest, ExecuteResponse } from "@ai-gateway/core-contracts";
import type { AuthMiddleware } from "./auth.js";
import type { CacheMiddleware } from "./cache.js";
import type { RateLimitMiddleware } from "./rate-limit.js";
import type { AuthContext } from "./types.js";
import { resolveAuthenticatedTenant } from "./tenant.js";

export type DownstreamHandler = (
  req: ExecuteRequest,
  auth: AuthContext,
) => Promise<ExecuteResponse>;

export interface MiddlewarePipelineOptions {
  auth: AuthMiddleware;
  rateLimit: RateLimitMiddleware;
  cache: CacheMiddleware;
}

export class MiddlewarePipeline {
  private readonly auth: AuthMiddleware;
  private readonly rateLimit: RateLimitMiddleware;
  private readonly cache: CacheMiddleware;

  constructor(options: MiddlewarePipelineOptions) {
    this.auth = options.auth;
    this.rateLimit = options.rateLimit;
    this.cache = options.cache;
  }

  async run(
    req: ExecuteRequest,
    apiKey: string | undefined,
    downstream: DownstreamHandler,
  ): Promise<ExecuteResponse> {
    const auth = await this.auth.authenticateAsync(apiKey, req.tenant);
    const effectiveRequest: ExecuteRequest = {
      ...req,
      tenant: resolveAuthenticatedTenant(req.tenant, auth.tenant),
    };

    this.auth.authorize(auth, "inference.execute", effectiveRequest.tenant);
    await this.rateLimit.checkOrThrow(effectiveRequest.tenant);

    const cached = await this.cache.get(effectiveRequest);
    if (cached) return cached;

    const response = await downstream(effectiveRequest, auth);
    await this.cache.set(effectiveRequest, response);
    return response;
  }
}
