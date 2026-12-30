import { describe, expect, it } from "vitest";
import { EnvelopeEncryptor, type KeyEncryptionProvider } from "../src/envelope-encryption.js";

class FakeKeyProvider implements KeyEncryptionProvider {
  public version = "v1";
  private readonly versions = new Map<string, string>();

  async wrapKey(dataEncryptionKey: Uint8Array) {
    this.versions.set(this.version, this.version);
    return {
      wrappedKey: Uint8Array.from(dataEncryptionKey),
      keyId: "test-kek",
      keyVersion: this.version,
    };
  }

  retireVersion(version: string) {
    this.versions.delete(version);
  }

  async unwrapKey(input: { wrappedKey: Uint8Array; keyId: string; keyVersion: string }) {
    if (input.keyId !== "test-kek" || !this.versions.has(input.keyVersion)) {
      throw new Error("Unknown test key version.");
    }
    return Uint8Array.from(input.wrappedKey);
  }
}

describe("EnvelopeEncryptor", () => {
  it("round-trips a secret and does not serialize plaintext", async () => {
    const encryptor = new EnvelopeEncryptor(new FakeKeyProvider());
    const envelope = await encryptor.encrypt("provider-secret");
    expect(envelope).not.toContain("provider-secret");
    await expect(encryptor.decrypt(envelope)).resolves.toBe("provider-secret");
  });

  it("uses a fresh DEK and IV for each encryption", async () => {
    const encryptor = new EnvelopeEncryptor(new FakeKeyProvider());
    const first = await encryptor.encrypt("same-secret");
    const second = await encryptor.encrypt("same-secret");
    expect(first).not.toBe(second);
    await expect(encryptor.decrypt(first)).resolves.toBe("same-secret");
    await expect(encryptor.decrypt(second)).resolves.toBe("same-secret");
  });

  it("rewraps the DEK to a newer key version without changing the payload", async () => {
    const provider = new FakeKeyProvider();
    const encryptor = new EnvelopeEncryptor(provider);
    const original = await encryptor.encrypt("rotation-safe-secret");
    provider.version = "v2";
    const rotated = await encryptor.rewrap(original);
    expect(JSON.parse(rotated).keyVersion).toBe("v2");
    await expect(encryptor.decrypt(rotated)).resolves.toBe("rotation-safe-secret");
  });

  it("rejects modified ciphertext", async () => {
    const encryptor = new EnvelopeEncryptor(new FakeKeyProvider());
    const envelope = JSON.parse(await encryptor.encrypt("secret"));
    envelope.ciphertext = Buffer.from("tampered").toString("base64");
    await expect(encryptor.decrypt(JSON.stringify(envelope))).rejects.toThrow();
  });

  it("rejects malformed and unsupported envelopes", async () => {
    const encryptor = new EnvelopeEncryptor(new FakeKeyProvider());
    await expect(encryptor.decrypt("not-json")).rejects.toThrow("Invalid encrypted envelope.");
    await expect(
      encryptor.decrypt(JSON.stringify({ format: "other", version: 2 })),
    ).rejects.toThrow("Unsupported encrypted envelope format.");
  });

  it("rejects non-canonical base64 and invalid fixed-size fields before key lookup", async () => {
    const encryptor = new EnvelopeEncryptor(new FakeKeyProvider());
    const valid = JSON.parse(await encryptor.encrypt("secret"));

    await expect(
      encryptor.decrypt(JSON.stringify({ ...valid, wrappedKey: "%%%not-base64%%%" })),
    ).rejects.toThrow("Malformed encrypted envelope.");
    await expect(
      encryptor.decrypt(JSON.stringify({ ...valid, iv: Buffer.alloc(8).toString("base64") })),
    ).rejects.toThrow("Malformed encrypted envelope.");
    await expect(
      encryptor.decrypt(JSON.stringify({ ...valid, authTag: Buffer.alloc(8).toString("base64") })),
    ).rejects.toThrow("Malformed encrypted envelope.");
    await expect(encryptor.decrypt(" ".repeat(1_048_577))).rejects.toThrow(
      "Malformed encrypted envelope.",
    );
  });

  it("fails closed when a historical key version is unavailable", async () => {
    const provider = new FakeKeyProvider();
    const encryptor = new EnvelopeEncryptor(provider);
    const envelope = await encryptor.encrypt("secret");
    provider.retireVersion("v1");
    await expect(encryptor.decrypt(envelope)).rejects.toThrow("Unknown test key version.");
  });

  it("rejects a provider-returned data key with an invalid length", async () => {
    const provider: KeyEncryptionProvider = {
      async wrapKey() {
        return { wrappedKey: Uint8Array.of(1), keyId: "bad-key", keyVersion: "v1" };
      },
      async unwrapKey() {
        return new Uint8Array(16);
      },
    };
    const encryptor = new EnvelopeEncryptor(provider);
    const envelope = await encryptor.encrypt("secret");
    await expect(encryptor.decrypt(envelope)).rejects.toThrow(
      "Key provider returned an invalid data-encryption key.",
    );
  });
});
