-- Durable, tenant-scoped agent run checkpoints and idempotency keys.
CREATE TABLE IF NOT EXISTS runtimeos_agent_runs (
  run_id text PRIMARY KEY,
  tenant_id text NOT NULL,
  workspace_id text NOT NULL,
  principal_id text NOT NULL,
  idempotency_key text NOT NULL,
  revision bigint NOT NULL CHECK (revision >= 0),
  status text NOT NULL CHECK (status IN ('running','completed','completed_with_errors','failed','cancelled','planned')),
  checkpoint jsonb NOT NULL,
  started_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  CONSTRAINT runtimeos_agent_runs_idempotency_unique
    UNIQUE (tenant_id, workspace_id, principal_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS runtimeos_agent_runs_scope_updated_idx
  ON runtimeos_agent_runs (tenant_id, workspace_id, principal_id, updated_at DESC);
