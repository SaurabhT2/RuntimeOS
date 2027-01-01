CREATE TABLE IF NOT EXISTS runtimeos_budget_usage (
  id BIGSERIAL PRIMARY KEY,
  organization_id TEXT NOT NULL,
  workspace_id TEXT,
  workspace_key TEXT GENERATED ALWAYS AS (COALESCE(workspace_id, '')) STORED,
  project_id TEXT,
  project_key TEXT GENERATED ALWAYS AS (COALESCE(project_id, '')) STORED,
  user_id TEXT,
  application_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  correlation_id TEXT,
  provider_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  cost_usd NUMERIC(20, 10) NOT NULL CHECK (cost_usd >= 0),
  input_tokens BIGINT NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens BIGINT NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT runtimeos_budget_usage_idempotency
    UNIQUE (organization_id, workspace_key, project_key, application_id, request_id)
);
CREATE INDEX IF NOT EXISTS runtimeos_budget_usage_tenant_time_idx
  ON runtimeos_budget_usage (organization_id, workspace_key, recorded_at DESC);
CREATE INDEX IF NOT EXISTS runtimeos_budget_usage_provider_time_idx
  ON runtimeos_budget_usage (organization_id, workspace_key, provider_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS runtimeos_budget_usage_application_time_idx
  ON runtimeos_budget_usage (organization_id, application_id, recorded_at DESC);
