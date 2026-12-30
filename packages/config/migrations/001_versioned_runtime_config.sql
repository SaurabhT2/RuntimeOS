CREATE TABLE IF NOT EXISTS runtimeos_config_versions (
  version bigserial PRIMARY KEY,
  config_key text NOT NULL CHECK (length(config_key) > 0),
  payload jsonb NOT NULL,
  active boolean NOT NULL DEFAULT false,
  actor text NOT NULL CHECK (length(actor) > 0),
  change_summary text NOT NULL CHECK (length(change_summary) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS runtimeos_config_one_active_per_key
  ON runtimeos_config_versions (config_key) WHERE active = true;
CREATE INDEX IF NOT EXISTS runtimeos_config_history_idx
  ON runtimeos_config_versions (config_key, version DESC);
