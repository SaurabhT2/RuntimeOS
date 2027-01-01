# @ai-gateway/config

**Status:** implemented (EM-1; extended EM-6). Zod-validated, hot-reloadable
`GatewayConfig` loader (architecture §10.6; Blueprint §8.2).

## Public API

- `gatewayConfigSchema` — the Zod schema for `GatewayConfig`.
- `DEFAULT_GATEWAY_CONFIG` — sane defaults, fully override-able.
- `loadConfig(source)` — loads and validates a `GatewayConfig` once.
- `watchConfig(source, onChange, onError?)` — loads once, then re-validates
  on every underlying source change, invoking `onChange` only when the
  validated config actually differs from the last-known-good value, and
  `onError` (never a thrown/unhandled rejection) when a reload is invalid.
  Returns a `ConfigWatchHandle` with `.current` and `.close()`.
- `ConfigSource` implementations: `EnvConfigSource` (single JSON env var, no
  hot-reload — env vars are fixed for a process's lifetime), `FileConfigSource`
  (JSON file on disk, hot-reload via `fs.watch`), `InMemoryConfigSource`
  (test/embedding helper, hot-reload via `.set()`), and
  `PostgresVersionedConfigStore` (durable immutable versions, atomic active
  pointer, cross-instance polling and actor-attributed activation history).
- `ConfigError` — thrown for unreadable sources or schema-validation failures.

## Durable versioned configuration (R-08)

`PostgresVersionedConfigStore` validates each candidate against
`gatewayConfigSchema` before inserting an immutable version. Activation and
rollback atomically move the active pointer under a Pos���q�^