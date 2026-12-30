CREATE TABLE IF NOT EXISTS runtimeos_config_versions (
  version bigserial PRIMARY KEY,
  config_key text NOT NULL CHECK (length(config_key) > 0),
  payload jsonb NOT NULL,
  actor text NOT NULL CHECK (length(actor) > 0),
  change_summary text NOT NULL CHECK (length(change_summary) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS runtimeos_config_history_idx
  ON runtimeos_config_versions (config_key, version DESC);
CREATE TABLE IF NOT EXISTS runtimeos_config_heads (
  config_key text PRIMARY KEY CHECK (length(config_key) > 0),
  active_version bigint NOT NULL REFERENCES runtimeos_config_versions(version),
  activated_at timestamptz NOT NULL DEFAULT now()
);
