# ADR-0037: Redis-backed shared gateway state

- **Status:** Accepted (R-03 implementation)
- **Date:** 2026-12-31
- **Context:** Architecture §23.1 requires rate limits, response cache, circuit breakers and provider health to be shared across stateless gateway instances. Process-local maps make enforcement and failover inconsistent when replicas receive different requests.

## Decision

A single Redis client is created by the gateway-runtime composition root and injected into all four state domains. Redis is the shared source of truth for ephemeral distributed state:

- Rate limiting uses a Lua token-bucket operation, keyed by tenant scope, so quota consumption is atomic across instances.
- Response cache entries are tenant-scoped by default and use Redis TTL; `clear()` invalidates the shared keyspace.
- Circuit-breaker rolling outcomes, state transitions and half-open probe admission use one Lua operation. Only one caller across all instances can acquire the half-open probe.
- Provider health uses atomic Lua updates for failure counters and recovery; health snapshots are visible to all instances.

`REDIS_URL` is required when `NODE_ENV=production` in both the Node gateway and Vercel adapter. Development may omit it and use explicitly process-local in-memory implementations. A configured Redis client is never silently replaced by local state.

## Failure semantics

- Startup: if configured Redis cannot connect, bootstrap fails and the gateway does not start serving requests.
- Rate limit, circuit breaker and provider health: fail closed when Redis operations fail. The gateway does not bypass quota or reliability gates using stale process-local state.
- Response cache: fail open. A cache read failure is treated as a miss and a cache write failure is dropped; inference remains available because cache is an optimization, not an authorization or quota boundary.
- Recovery: the Redis client reconnect strategy is used; distributed operations resume against the shared Redis state after connectivity returns. No local shadow state is promoted or merged.

## Validation

The CI workflow provisions ephemeral Redis 7. Integration tests use two independent Redis clients to verify cross-client quota contention, tenant isolation, shared cache visibility/invalidation, shared circuit transitions and exclusive half-open admission, plus provider-health failure/recovery. The full workspace test, typecheck, build and formatting gates remain required.

## Consequences

Redis availability is now a production dependency. Operators must provision a highly available Redis endpoint, set `REDIS_URL` in each gateway deployment, monitor Redis connectivity/latency, and use TLS/authentication in production. Redis is not used as the source of truth for budget governance or other durable financial state.
