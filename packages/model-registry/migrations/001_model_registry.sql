-- RuntimeOS model registry. Apply with the repository migration runner.
CREATE TABLE IF NOT EXISTS runtimeos_model_registry (
  provider_id text NOT NULL CHECK (length(provider_id) > 0),
  model_id text NOT NULL CHECK (length(model_id) > 0),
  descriptor jsonb NOT NULL,
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider_id, model_id),
  CHECK (descriptor->>'providerId' = provider_id),
  CHECK (descriptor->>'modelId' = model_id)
);
CREATE INDEX IF NOT EXISTS runtimeos_model_registry_enabled_idx
  ON runtimeos_model_registry ((descriptor #>> '{availability,enabled}'));
