import { z } from "zod";
import { CREDENTIAL_SCOPES, type CredentialScope } from "@ai-gateway/config";
import { ROLES, type ApiKeyRecord, type Role } from "@ai-gateway/middleware";
import type { GatewayRuntimeConfig } from "@ai-gateway/gateway-runtime";

/**
 * `apps/gateway-server`'s own bootstrap-level configuration â€” distinct
 * from `@ai-gateway/config`'s `GatewayConfig` (architecture Â§10.6, frozen
 * EM-1). `GatewayConfig` covers tenant/admin-facing routing/reliability
 * policy; it has no section for *this process's* own concerns (listen
 * address, which env var holds which provider's platform key, API-key
 * records, rate-limit/cache tuning) â€” the same gap ADR-0006 (`policy-engine`)
 * and ADR-0009 (`middleware`) already documented one layer down. Per both
 * ADRs' own resolution ("a future composition root would populate these
 * same constructor options from an extended config schema"), this file
 * *is* that composition root, and these are exactly the constructor
 * options ADR-0009 anticipated â€” not a `GatewayConfig` schema change.
 *
 * `GatewayServerConfig` extends `@ai-gateway/gateway-runtime`'s
 * `GatewayRuntimeConfig` with exactly one addition: `http` (listen
 * address/port), which only this app's own `createServer().listen()`
 * call needs â€” `bootstrap()` never reads it (see `gateway-runtime`'s
 * README, "Why `GatewayRuntimeConfig` has no `http` section").
 *
 * Every field is loaded from `process.env` and validated with Zod at
 * startup: an inv¶»§q«^