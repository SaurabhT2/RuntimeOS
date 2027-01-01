CREATE TABLE IF NOT EXISTS runtimeos_config_events (
  event_id bigserial PRIMARY KEY,
  config_key text NOT NULL CHECK (length(config_key) > 0),
  event_type text NOT NULL CHECK (event_type IN ('activate', 'rollback')),
  actor text NOT NULL CHECK (length(actor) > 0),
  change_summary text NOT NULL CHECK (length(change_summary) > 0),
  from_version bigint REFERENCES runtimeos_config_versions(version),
  to_version bigint NOT NULL REFERENCES runtimeos_config_versions(version),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS runtimeos_config_events_history_idx
  ON runtimeos_config_events (config_key, event_id DESC);


CREATE OR REPLACE FUNCTION runtimeos_activate_config_version(
  requested_config_key text,
  requested_version bigint,
  requested_actor text,
  requested_summary text,
  requested_event_type text
) RETURNS bigint LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  previous_version bigint;
  target_version bigint;
BEGIN
  IF requested_event_type NOT IN ('activate', 'rollback') THEN
    RAISE EXCEPTION 'unsupported runtime configuration event type';
  END IF;
  IF length(trim(requested_actor)) = 0 OR length(trim(requested_summary)) = 0 THEN
    RAISE EXCEPTION 'runtime configuration actor and summary are required';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(requested_config_key, 0));
  SELECT active_version INTO previous_version
    FROM runtimeos_config_heads
    WHERE config_key = requested_config_key
    FOR UPDATE;
  SELECT version INTO target_version
    FROM runtimeos_config_versions
    WHERE config_key = requested_config_key AND version = requested_version;
  IF target_version IS NULL THEN
    RETURN NULL;
  END IF;

  INSERT INTO runtimeos_config_heads (config_key, active_version)
  VALUES (requested_config_key, target_version)
  ON CONFLICT (config_key)
  DO UPDATE SET active_version = EXCLUDED.active_version, activated_at = now();

  INSERT INTO runtimeos_config_events
    (config_key, event_type, actor, change_summary, from_version, to_version)
  VALUES
    (requested_config_key, requested_event_type, requested_actor,
     requested_summary, previous_version, target_version);

  RETURN target_version;
END;
$$;

CREATE OR REPLACE FUNCTION runtimeos_reject_config_history_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'runtime configuration history is immutable';
END;
$$;

DROP TRIGGER IF EXISTS runtimeos_config_versions_immutable ON runtimeos_config_versions;
CREATE TRIGGER runtimeos_config_versions_immutable
  BEFORE UPDATE OR DELETE ON runtimeos_config_versions
  FOR EACH ROW EXECUTE FUNCTION runtimeos_reject_config_history_mutation();

DROP TRIGGER IF EXISTS runtimeos_config_events_immutable ON runtimeos_config_events;
CREATE TRIGGER runtimeos_config_events_immutable
  BEFORE UPDATE OR DELETE ON runtimeos_config_events
  FOR EACH ROW EXECUTE FUNCTION runtimeos_reject_config_history_mutation();
