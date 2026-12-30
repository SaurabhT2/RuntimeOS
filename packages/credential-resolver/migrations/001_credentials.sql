-- Encrypted provider credentials. Plaintext is never accepted by this table.
CREATE TABLE IF NOT EXISTS runtimeos_credentials (
  row_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK (scope IN ('user','project','workspace','organization','platform')),
  provider text NOT NULL CHECK (length(provider) > 0),
  scope_value text NOT NULL CHECK (length(scope_value) > 0),
  tenant_key text NOT NULL,
  tenant jsonb NOT NULL,
  encrypted_key text NOT NULL CHECK (length(encrypted_key) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scope, provider, scope_value, tenant_key)
);
CREATE INDEX IF NOT EXISTS runtimeos_credentials_tenant_idx
  ON runtimeos_credentials ((tenant->>'organizationId'), (tenant->>'workspaceId'), (tenant->>'projectId'));
