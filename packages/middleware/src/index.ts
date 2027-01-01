/**
 * @ai-gateway/middleware
 *
 * Auth, authenticated tenant binding, rate limiting, and response caching.
 */
export { AuthMiddleware, type AuthMiddlewareOptions } from "./auth.js";
export { RateLimitMiddleware, type RateLimitMiddlewareOptions } from "./rate-limit.js";
export { CacheMiddleware, type CacheMiddlewareOptions } from "./cache.js";
export {
  MiddlewarePipeline,
  type MiddlewarePipelineOptions,
  type DownstreamHandler,
} from "./pipeline.js";
export { resolveAuthenticatedTenant } from "./tenant.js";
export {
  ROLES,
  type Role,
  type AuthContext,
  type ApiKeyRecord,
  type RateLimitResult,
  type TenantContext,
} from "./types.js";

export {
  PostgresIdentityStore,
  type IdentitySqlExecutor,
  type PrincipalType,
  type PrincipalRole,
  type PrincipalGrant,
  type PrincipalRecord,
  type AuthenticatedPrincipalRecord,
  type CreatePrincipalInput,
  type GrantPrincipalInput,
} from "./identity-store.js";

export {
  AuthorizationService,
  AUTHORIZATION_ACTIONS,
  type AuthorizationAction,
  type ResourceType,
  type AuthorizationRequest,
} from "./authorization.js";
