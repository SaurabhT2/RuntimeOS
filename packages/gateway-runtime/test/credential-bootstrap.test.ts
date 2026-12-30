import { describe, expect, it } from "vitest";
import {
  EnvelopeEncryptor,
  InMemoryCredentialStore,
  registerCredential,
  type AuditLogger,
  type KeyEncryptionProvider,
} from "@ai-gateway/credential-resolver";
import { bootstrap } from "../src/bootstrap.js";
import { testRuntimeConfig } from "../src/testing/fixtures.js";

class TestKeyProvider implements KeyEncryptionProvider {
  async wrapKey(dataEncryptionKey: Uint8Array) {
    return {
      wrappedKey: Uint8Array.from(dataEncryptionKey),
      keyId: "bootstrap-test-key",
      keyVersion: "v1",
    };
  }

  async unwrapKey(input: { wrappedKey: Uint8Array; keyId: string; keyVersion: string }) {
    if (input.keyId !== "bootstrap-test-key" || input.keyVersion !== "v1") {
      throw new Error("Unexpected key metadata.");
    }
    return Uint8Array.from(input.wrappedKey);
  }
}

const auditLogger: AuditLogger = { record: () => undefined };

describe("bootstrap credential adapter injection", () => {
  it("uses injected credential storage and an async envelope encryptor", async () => {
    const tenant = { organizationId: "org-injected", workspaceId: "ws-injected" };
    const credentialStore = new InMemoryCredentialStore();
    const credentialEncryptor = new EnvelopeEncryptor(new TestKeyProvider());
    const app = await bootstrap(
      testRuntimeConfig({ credentialPriority: ["workspace", "platform"] }),
      {
        credentialStore,
        credentialEncryptor,
      },
    );

    await registerCredential(credentialStore, credentialEncryptor, auditLogger, {
      scope: "workspace",
      provider: "groq",
      tenant,
      plaintextKey: "injected-async-secret",
      actor: "test",
    });

    const resolved = await app.credentialResolver.resolve("groq", tenant);
    expect(resolved.key).toBe("injected-async-secret");
    expect(resolved.scope).toBe("workspace");
  });
});
