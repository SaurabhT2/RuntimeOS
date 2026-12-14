import { describe, expect, it } from "vitest";
import { EnvelopeEncryptor, type KeyEncryptionProvider } from "../src/envelope-encryption.js";
import { registerCredential } from "../src/resolver.js";
import { DbSecretSource } from "../src/sources/db-secret-source.js";
import { InMemoryCredentialStore } from "../src/store/credential-store.js";
import type { AuditLogger } from "../src/audit.js";
import type { TenantContext } from "../src/types.js";

class TestKeyProvider implements KeyEncryptionProvider {
  private readonly versions = new Set<string>();

  async wrapKey(dataEncryptionKey: Uint8Array) {
    this.versions.add("v1");
    return {
      wrappedKey: Uint8Array.from(dataEncryptionKey),
      keyId: "test-key",
      keyVersion: "v1",
    };
  }

  async unwrapKey(input: { wrappedKey: Uint8Array; keyId: string; keyVersion: string }) {
    if (input.keyId !== "test-key" || !this.versions.has(input.keyVersion)) {
      throw new Error("Key version unavailable.");
    }
    return Uint8Array.from(input.wrappedKey);
  }
}

function auditLogger(): AuditLogger {
  return { record: () => undefined };
}

describe("async envelope credential flow", () => {
  it("registers and fetches a credential through the async envelope encryptor", async () => {
    const tenant: TenantContext = { organizationId: "org-async", workspaceId: "ws-async" };
    const store = new InMemoryCredentialStore();
    const encryptor = new EnvelopeEncryptor(new TestKeyProvider());
    const registered = await registerCredential(store, encryptor, auditLogger(), {
      scope: "workspace",
      provider: "groq",
      tenant,
      plaintextKey: "async-provider-secret",
      actor: "test-actor",
    });

    const row = await store.getById(registered.rowId);
    expect(row?.encryptedKey).not.toContain("async-provider-secret");
    const source = new DbSecretSource(store, encryptor);
    await expect(source.fetch(`db://${registered.rowId}`)).resolves.toBe(
      "async-provider-secret",
    );
  });

  it("maps asynchronous unwrap failures to a non-retryable credential error", async () => {
    const tenant: TenantContext = { organizationId: "org-async", workspaceId: "ws-async" };
    const store = new InMemoryCredentialStore();
    const encryptor = new EnvelopeEncryptor(new TestKeyProvider());
    const registered = await registerCredential(store, encryptor, auditLogger(), {
      scope: "workspace",
      provider: "groq",
      tenant,
      plaintextKey: "async-provider-secret",
      actor: "test-actor",
    });
    const unavailableProvider: KeyEncryptionProvider = {
      async wrapKey(dataEncryptionKey) {
        return {
          wrappedKey: Uint8Array.from(dataEncryptionKey),
          keyId: "other",
          keyVersion: "v2",
        };
      },
      async unwrapKey() {
        throw new Error("KMS unavailable");
      },
    };
    const source = new DbSecretSource(store, new EnvelopeEncryptor(unavailableProvider));
    await expect(source.fetch(`db://${registered.rowId}`)).rejects.toMatchObject({
      code: "CREDENTIAL_INVALID",
      retryable: false,
    });
  });
});
