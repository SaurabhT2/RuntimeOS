-- Move the original unqualified credential table into the runtimeos schema
-- without dropping encrypted credentials, then add durable lifecycle state.
CREATE SCHEMA IF NOT EXISTS runtimeos;

DO $$
BEGIN
  IF to_regclass('runtimeos.runtimeos_credentials') IS NOT NULL
     AND to_regclass('public.runtimeos_credentials') IS NOT NULL THEN
    RAISE EXCEPTION
      'Both public.runtimeos_credentials and runtimeos.runtimeos_credentials exist; reconcile them before applying credential lifecycle migration.';
  ELSIF to_regclass('runtimeos.runtimeos_credentials') IS NULL
        AND to_regclass('public.runtimeos_credentials') IS NOT NULL THEN
    ALTER TABLE public.runtimeos_credentials SET SCHEMA runtimeos;
  END IF;
END
$$;

ALTER TABLE runtimeos.runtimeos_credentials
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_by text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'runtimeos_credentials_revocation_actor_check'
      AND conrelid = 'runtimeos.runtimeos_credentials'::regclass
  ) THEN
    ALTER TABLE runtimeos.runtimeos_credentials
      ADD CONSTRAINT runtimeos_credentials_revocation_actor_check
      CHECK ((revoked_at IS NULL) = (revoked_by IS NULL));
  END IF;
END
$$;

-- Revocation is a tombstone. Only one active credential may exist per scope.
ALTER TABLE runtimeos.runtimeos_credentials
  DROP CONSTRAINT IF EXISTS runtimeos_credentials_scope_provider_scope_value_tenant_key_key;

CREATE UNIQUE INDEX IF NOT EXISTS runtimeos_credentials_active_scope_uq
  ON runtimeos.runtimeos_credentials (scope, provider, scope_value, tenant_key)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS runtimeos_credentials_tenant_idx
  ON runtimeos.runtimeos_credentials
    ((tenant->>'organizationId'), (tenant->>'workspaceId'), (tenant->>'projectId'));

CREATE INDEX IF NOT EXISTS runtimeos_credentials_expiry_idx
  ON runtimeos.runtimeos_credentials (expires_at)
  WHERE revoked_at IS NULL AND expires_at IS NOT NULL;
