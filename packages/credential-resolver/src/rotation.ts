import { GatewayError } from "@ai-gateway/core-contracts";
import type { AuditLogger } from "./audit.js";
import type { EnvelopeEncryptor } from "./envelope-encryption.js";
import type { CredentialStore, RotatableCredentialStore } from "./store/credential-store.js";

/**
 * Rewraps a stored credential's DEK under the key provider's current KEK.
 * Ciphertext replacement uses compare-and-swap so a concurrent credential
 * update cannot be overwritten by a stale rotation attempt.
 *
 * Returns false when the row changed between read and write. The caller can
 * retry by fetching the latest row. No plaintext credential is materialized.
 */
export async function rotateCredentialEnvelope(
  store: RotatableCredentialStore,
  encryptor: EnvelopeEncryptor,
  auditLogger: AuditLogger,
  rowId: string,
  actor: string,
): Promise<boolean> {
  const row = await store.getById(rowId);
  if (!row || row.revokedAt || (row.expiresAt != null && Date.parse(row.expiresAt) <= Date.now())) {
    throw new GatewayError("CREDENTIAL_NOT_FOUND", "Credential not found or unavailable.", false);
  }

  let nextEncryptedKey: string;
  try {
    nextEncryptedKey = await encryptor.rewrap(row.encryptedKey);
  } catch {
    auditLogger.record({
      type: "rotate",
      actor,
      scope: row.scope,
      tenant: row.tenant,
      provider: row.provider,
      outcome: "failure",
      detail: "credential envelope could not be rewrapped",
    });
    throw new GatewayError("CREDENTIAL_INVALID", "Credential key rotation failed.", false);
  }

  let updated: boolean;
  try {
    updated = await store.compareAndSwapEncryptedKey(row.rowId, row.encryptedKey, nextEncryptedKey);
  } catch {
    auditLogger.record({
      type: "rotate",
      actor,
      scope: row.scope,
      tenant: row.tenant,
      provider: row.provider,
      outcome: "failure",
      detail: "credential envelope update failed",
    });
    throw new GatewayError("INTERNAL_ERROR", "Credential key rotation could not be saved.", true);
  }

  auditLogger.record({
    type: "rotate",
    actor,
    scope: row.scope,
    tenant: row.tenant,
    provider: row.provider,
    outcome: updated ? "success" : "failure",
    detail: updated ? undefined : "credential changed concurrently; rotation was not applied",
  });
  return updated;
}

/** Revokes a credential without deleting its durable audit tombstone. */
export async function revokeCredential(
  store: CredentialStore,
  auditLogger: AuditLogger,
  rowId: string,
  actor: string,
): Promise<boolean> {
  const row = await store.getById(rowId);
  if (!row) return false;
  const revoked = await store.revoke(rowId, actor);
  auditLogger.record({
    type: "revoke",
    actor,
    scope: row.scope,
    tenant: row.tenant,
    provider: row.provider,
    outcome: revoked ? "success" : "failure",
    detail: revoked ? undefined : "Credential was already revoked.",
  });
  return revoked;
}
