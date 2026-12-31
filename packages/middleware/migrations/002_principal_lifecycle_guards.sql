ALTER TABLE runtimeos_principal_grants
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_by text;

CREATE INDEX IF NOT EXISTS runtimeos_principal_grants_active_scope_idx
  ON runtimeos_principal_grants (principal_id, organization_id, workspace_id, project_id)
  WHERE revoked_at IS NULL;

CREATE OR REPLACE FUNCTION runtimeos_guard_principal_identity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.principal_id IS DISTINCT FROM OLD.principal_id THEN
    RAISE EXCEPTION 'principal_id is immutable' USING ERRCODE = '22000';
  END IF;
  IF NEW.principal_type IS DISTINCT FROM OLD.principal_type THEN
    RAISE EXCEPTION 'principal_type is immutable' USING ERRCODE = '22000';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS runtimeos_principal_identity_immutable ON runtimeos_principals;
CREATE TRIGGER runtimeos_principal_identity_immutable
  BEFORE UPDATE OF principal_id, principal_type ON runtimeos_principals
  FOR EACH ROW EXECUTE FUNCTION runtimeos_guard_principal_identity();

CREATE OR REPLACE FUNCTION runtimeos_guard_principal_grant_type()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  principal_kind text;
BEGIN
  SELECT principal_type INTO principal_kind
  FROM runtimeos_principals
  WHERE principal_id = NEW.principal_id;
  IF principal_kind IS NULL THEN
    RAISE EXCEPTION 'principal does not exist' USING ERRCODE = '23503';
  END IF;
  IF principal_kind = 'application' AND (NEW.role IS NOT NULL OR NEW.permission IS NULL) THEN
    RAISE EXCEPTION 'application principals require explicit permission grants' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS runtimeos_principal_grant_type_guard ON runtimeos_principal_grants;
CREATE TRIGGER runtimeos_principal_grant_type_guard
  BEFORE INSERT OR UPDATE ON runtimeos_principal_grants
  FOR EACH ROW EXECUTE FUNCTION runtimeos_guard_principal_grant_type();
