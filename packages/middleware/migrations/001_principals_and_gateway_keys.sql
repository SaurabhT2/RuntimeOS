CREATE TABLE IF NOT EXISTS runtimeos_principals (
  principal_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  principal_type text NOT NULL CHECK (principal_type IN ('user','application')),
  display_name text NOT NULL CHECK (length(display_name) > 0),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS runtimeos_gateway_keys (
  key_id uuid PRIMARY KEY,
  principal_id uuid NOT NULL REFERENCES runtimeos_principals(principal_id),
  verifier char(64) NOT NULL UNIQUE,
  audience text NOT NULL CHECK (length(audience) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by text,
  last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS runtimeos_gateway_keys_principal_idx
  ON runtimeos_gateway_keys (principal_id) WHERE revoked_at IS NULL;
CREATE TABLE IF NOT EXISTS runtimeos_principal_grants (
  grant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  principal_id uuid NOT NULL REFERENCES runtimeos_principals(principal_id),
  role text CHECK (role IN ('org_admin','workspace_admin','member')),
  permission text,
  organization_id text NOT NULL CHECK (length(organization_id) > 0),
  workspace_id text,
  project_id text,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((role IS NOT NULL AND permission IS NULL) OR (role IS NULL AND permission IS NOT NULL)),
  CHECK (project_id IS NULL OR workspace_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS runtimeos_principal_grants_principal_idx
  ON runtimeos_principal_grants (principal_id, organization_id);
