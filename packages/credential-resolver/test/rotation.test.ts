import { describe, expect, it, vi } from "vitest";
import {
  EnvelopeEncryptor,
  InMemoryCredentialStore,
  rotateCredentialEnvelope,
  type AuditEvent,
  type AuditLogger,
  type KeyEncryptionProvider,
} from "../src/index.js";
import { registerCredential } from "../src/resolver.js";

class VersionedTestKeyProvider implements KeyEncryptionProvider {
  currentVersion = "v1";
  private readonly availableVersions = new Set<string>();

  async wrapKey(dataEncryptionKey: Uint8Array) {
    this.availableVersions.add(this.currentVersion);
    return {
      wrappedKey: Uint8Array.from(dataEncryptionKey),
      keyId: "rotation-test-key",
      keyVersion: this.currentVersion,
    };
  }

  async unwrapKey(input: { wrappedKey: Uint8Array; keyId: string; keyVersion: string }) {
    if (input.keyId !== "rotation-test-key" || !this.availableVersions.has(input.keyVersion)) {
      throw new Error("Historical key version unavailable.");
    }
    return Uint8Array.from(input.wrappedKey);
  }
}

function createAuditLogger(events: Array<Omit<AuditEvent, "timestamp">>): AuditLogger {
  return {
    record(event) {
      events.push(event);
    },
  };
}

describe("credential envelope rotation", () => {
  it("rewraps a stored credential under the current key version without changing its secret", async () => {
    const provider = new VersionedTestKeyProvider();
    const encryptor = new EnvelopeEncryptor(provider);
    const store = new InMemoryCredentialStore();
    const events: Array<Omit<AuditEvent, "timestamp">> = [];
    const audit = createAuditLogger(events);
    const registered = await registerCredential(store, encryptor, audit, {
      scope: "workspace",
      provider: "groq",
      tenant: { organizationId: "org-rotate", workspaceId: "ws-rotate" },
      plaintextKey: "rotation-secret",
      actor: "test-actor",
    });
    const before = await store.getById(registered.rowId);
    expect(before).not.toBeNull();
    expect(JSON.parse(before!.encryptedKey).keyVersion).toBe("v1");

    provider.currentVersion = "v2";
    const rotated = await rotateCredentialEnvelope(
      store,
      encryptor,
      audit,
      registered.rowId,
      "rotation-operator",
    );

    const after = await store.getById(registered.rowId);
    expect(rotated).toBe(true);
    expect(JSON.parse(after!.encryptedKey).keyVersion).toBe("v2");
    await expect(encryptor.decrypt(after!.encryptedKey)).resolves.toBe("rotation-secret");
    expect(events.at(-1)).toMatchObject({ type: "rotate", outcome: "success" });
    expect(JSON.stringify(events)).not.toContain("rotation-secret");
  });

  it("does not overwrite a credential changed concurrently", async () => {
    const provider = new VersionedTestKeyProvider();
    const encryptor = new EnvelopeEncryptor(provider);
    const store = new InMemoryCredentialStore();
    const events: Array<Record<string, unknown>> = [];
    const registered = await registerCredential(store, encryptor, createAuditLogger(events), {
      scope: "workspace",
      provider: "groq",
      tenant: { organizationId: "org-race", workspaceId: "ws-race" },
      plaintextKey: "race-secret",
      actor: "test-actor",
    });
    const before = await store.getById(registered.rowId);
    const compareAndSwap = vi.spyOn(store, "compareAndSwapEncryptedKey").mockResolvedValue(false);

    provider.currentVersion = "v2";
    const rotated = await rotateCredentialEnvelope(
      store,
      encryptor,
      createAuditLogger(events),
      registered.rowId,
      "rotation-operator",
    );

    const after = await store.getById(registered.rowId);
    expect(rotated).toBe(false);
    expect(after?.encryptedKey).toBe(before?.encryptedKey);
    expect(events.at(-1)).toMatchObject({ type: "rotate", outcome: "failure" });
    compareAndSwap.mockRestore();
  });

  it("audits and reports a non-retryable error when key rewrapping fails", async () => {
    const provider = new VersionedTestKeyProvider();
    const encryptor = new EnvelopeEncryptor(provider);
    const store = new InMemoryCredentialStore();
    const events: Array<Omit<AuditEvent, "timestamp">> = [];
    const registered = await registerCredential(store, encryptor, createAuditLogger(events), {
      scope: "workspace",
      provider: "groq",
      tenant: { organizationId: "org-rewrap-failure", workspaceId: "ws-rewrap-failure" },
      plaintextKey: "rewrap-failure-secret",
      actor: "test-actor",
    });
    const failingEncryptor = {
      rewrap: vi.fn().mockRejectedValue(new Error("KMS unavailable")),
    } as unknown as EnvelopeEncryptor;

    await expect(
      rotateCredentialEnvelope(
        store,
        failingEncryptor,
        createAuditLogger(events),
        registered.rowId,
        "rotation-operator",
      ),
    ).rejects.toMatchObject({ code: "CREDENTIAL_INVALID", retryable: false });
    expect(events.at(-1)).toMatchObject({
      type: "rotate",
      outcome: "failure",
      detail: "credential envelope could not be rewrapped",
    });
  });

  it("audits and reports a retryable error when compare-and-swap persistence fails", async () => {
    const provider = new VersionedTestKeyProvider();
    const encryptor = new EnvelopeEncryptor(provider);
    const store = new InMemoryCredentialStore();
    const events: Array<Omit<AuditEvent, "timestamp">> = [];
    const registered = await registerCredential(store, encryptor, createAuditLogger(events), {
      scope: "workspace",
      provider: "groq",
      tenant: { organizationId: "org-save-failure", workspaceId: "ws-save-failure" },
      plaintextKey: "save-failure-secret",
      actor: "test-actor",
    });
    vi.spyOn(store, "compareAndSwapEncryptedKey").mockRejectedValue(
      new Error("database unavailable"),
    );

    provider.currentVersion = "v2";
    await expect(
      rotateCredentialEnvelope(
        store,
        encryptor,
        createAuditLogger(events),
        registered.rowId,
        "rotation-operator",
      ),
    ).rejects.toMatchObject({ code: "INTERNAL_ERROR", retryable: true });
    expect(events.at(-1)).toMatchObject({
      type: "rotate",
      outcome: "failure",
      detail: "credential envelope update failed",
    });
  });

  it("returns a non-retryable not-found error for an unknown row", async () => {
    const encryptor = new EnvelopeEncryptor(new VersionedTestKeyProvider());
    await expect(
      rotateCredentialEnvelope(
        new InMemoryCredentialStore(),
        encryptor,
        createAuditLogger([]),
        "missing-row",
        "rotation-operator",
      ),
    ).rejects.toMatchObject({ code: "CREDENTIAL_NOT_FOUND", retryable: false });
  });
});
