import { z } from "zod";
import { CREDENTIAL_SCOPES, type CredentialScope } from "@ai-gateway/config";
import { ROLES, type ApiKeyRecord, type Role } from "@ai-gateway/middleware";
import type { GatewayRuntimeConfig } from "@ai-gateway/gateway-runtime";

/**
 * `apps/vercel-adapter`'s own bootstrap-level configuration loader â€” the
 * Vercel counterpart of `apps/gateway-server/src/server-config.ts`. Both
 * apps load and validate `process.env` independently (environment-
 * variable surface is itself a hosting-layer concern: naming, defaults,
 * and validation for *this app's own env vars* is not part of what
 * `@ai-gateway/gateway-runtime` shares â€” see that package's README), but
 * every recognized variable name/default/validation rule here is
 * identical to `apps/gateway-server`'s, so an operator migrating a Node
 * deployment's environment to a Vercel Project's Environment Variables
 * carries the values over unchanged.
 *
 * The result is exactly `@ai-gateway/gateway-runtime`'s
 * `GatewayRuntimeConfig` â€” no Vercel-specific extension of it exists (there
 * is, deliberately, no `http: { host, port }` section here, unlike
 * `apps/gateway-server`'s `GatewayServerConfig`: `bootstrap()` never reads
 * one, and Vercel owns request routing entirely, so there is nothing
 * Vercel-specific to add to the shared shape). If a genuinely
 * Vercel-specific config field is ever needed, that is the point to
 * introduce a distinct `VercelAdapterConfig extends GatewayRuntimeConfi¶»§q«^