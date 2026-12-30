import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { CredentialEncryptor } from "./encryption.js";

/**
 * A deployment-owned key-encryption service. Implementations wrap and unwrap
 * data-encryption keys (DEKs); they must never persist or log plaintext DEKs.
 */
export interface KeyEncryptionProvider {
  wrapKey(dataEncryptionKey: Uint8Array): Promise<{
    wrappedKey: Uint8Array;
    keyId: string;
    keyVersion: string;
  }>;
  unwrapKey(input: {
    wrappedKey: Uint8Array;
    keyId: string;
    keyVersion: string;
  }): Promise<Uint8Array>;
}

/** Stable, versioned serialization stored by a durable CredentialStore adapter. */
export interface EncryptedEnvelopeV1 {
  format: "runtimeos-envelope";
  version: 1;
  algorithm: "A256GCM";
  keyId: string;
  keyVersion: string;
  wrappedKey: string;
  iv: string;
  authTag: string;
  ciphertext: string;
}

/**
 * Provider-neutral envelope encryption.
 *
 * A fresh random DEK encrypts each secret with AES-256-GCM. The injected
 * provider wraps that DEK using a deployment-managed KEK. This class does
 * not select a cloud KMS, persist credentials, or manage KEK lifecycle.
 */
export class EnvelopeEncryptor implements CredentialEncryptor {
  constructor(private readonly keyProvider: KeyEncryptionProvider) {}

  async encrypt(plaintext: string): Promise<string> {
    const dataEncryptionKey = randomBytes(32);
    try {
      const wrapped = await this.keyProvider.wrapKey(dataEncryptionKey);
      this.assertWrappedKey(wrapped);
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", dataEncryptionKey, iv);
      cipher.setAAD(Buffer.from("runtimeos-envelope-v1:aes-256-gcm", "utf8"));
      const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      const envelope: EncryptedEnvelopeV1 = {
        format: "runtimeos-envelope",
        version: 1,
        algorithm: "A256GCM",
        keyId: wrapped.keyId,
        keyVersion: wrapped.keyVersion,
        wrappedKey: Buffer.from(wrapped.wrappedKey).toString("base64"),
        iv: iv.toString("base64"),
        authTag: cipher.getAuthTag().toString("base64"),
        ciphertext: ciphertext.toString("base64"),
      };
      return JSON.stringify(envelope);
    } finally {
      dataEncryptionKey.fill(0);
    }
  }

  async decrypt(serializedEnvelope: string): Promise<string> {
    const envelope = this.parse(serializedEnvelope);
    const dataEncryptionKey = await this.keyProvider.unwrapKey({
      wrappedKey: Buffer.from(envelope.wrappedKey, "base64"),
      keyId: envelope.keyId,
      keyVersion: envelope.keyVersion,
    });
    try {
      this.assertDataKey(dataEncryptionKey);
      const decipher = createDecipheriv(
        "aes-256-gcm",
        dataEncryptionKey,
        Buffer.from(envelope.iv, "base64"),
      );
      decipher.setAAD(Buffer.from("runtimeos-envelope-v1:aes-256-gcm", "utf8"));
      decipher.setAuthTag(Buffer.from(envelope.authTag, "base64"));
      return Buffer.concat([
        decipher.update(Buffer.from(envelope.ciphertext, "base64")),
        decipher.final(),
      ]).toString("utf8");
    } finally {
      if (dataEncryptionKey instanceof Uint8Array) {
        dataEncryptionKey.fill(0);
      }
    }
  }

  /**
   * Rewraps the DEK under the provider's current KEK without decrypting or
   * re-encrypting the credential payload. Historical KEK versions must remain
   * unwrap-capable until every envelope using them has been migrated.
   */
  async rewrap(serializedEnvelope: string): Promise<string> {
    const envelope = this.parse(serializedEnvelope);
    const dataEncryptionKey = await this.keyProvider.unwrapKey({
      wrappedKey: Buffer.from(envelope.wrappedKey, "base64"),
      keyId: envelope.keyId,
      keyVersion: envelope.keyVersion,
    });
    try {
      this.assertDataKey(dataEncryptionKey);
      const wrapped = await this.keyProvider.wrapKey(dataEncryptionKey);
      this.assertWrappedKey(wrapped);
      return JSON.stringify({
        ...envelope,
        keyId: wrapped.keyId,
        keyVersion: wrapped.keyVersion,
        wrappedKey: Buffer.from(wrapped.wrappedKey).toString("base64"),
      } satisfies EncryptedEnvelopeV1);
    } finally {
      if (dataEncryptionKey instanceof Uint8Array) {
        dataEncryptionKey.fill(0);
      }
    }
  }

  private parse(serialized: string): EncryptedEnvelopeV1 {
    // Bound parsing and decoding work for values read from a credential store.
    if (serialized.length > 1_048_576) {
      throw new Error("Malformed encrypted envelope.");
    }

    let value: unknown;
    try {
      value = JSON.parse(serialized);
    } catch {
      throw new Error("Invalid encrypted envelope.");
    }
    if (
      typeof value !== "object" ||
      value === null ||
      !("format" in value) ||
      value.format !== "runtimeos-envelope" ||
      !("version" in value) ||
      value.version !== 1 ||
      !("algorithm" in value) ||
      value.algorithm !== "A256GCM"
    ) {
      throw new Error("Unsupported encrypted envelope format.");
    }

    const candidate = value as Partial<EncryptedEnvelopeV1>;
    if (
      typeof candidate.keyId !== "string" ||
      candidate.keyId.length === 0 ||
      candidate.keyId.length > 256 ||
      typeof candidate.keyVersion !== "string" ||
      candidate.keyVersion.length === 0 ||
      candidate.keyVersion.length > 256 ||
      typeof candidate.wrappedKey !== "string" ||
      typeof candidate.iv !== "string" ||
      typeof candidate.authTag !== "string" ||
      typeof candidate.ciphertext !== "string" ||
      candidate.wrappedKey.length === 0 ||
      candidate.wrappedKey.length > 87_384 ||
      candidate.ciphertext.length > 1_048_576
    ) {
      throw new Error("Malformed encrypted envelope.");
    }

    const wrappedKey = this.decodeBase64(candidate.wrappedKey);
    const iv = this.decodeBase64(candidate.iv);
    const authTag = this.decodeBase64(candidate.authTag);
    this.decodeBase64(candidate.ciphertext);
    if (wrappedKey.length === 0 || iv.length !== 12 || authTag.length !== 16) {
      throw new Error("Malformed encrypted envelope.");
    }
    return candidate as EncryptedEnvelopeV1;
  }

  private decodeBase64(value: string): Buffer {
    // Buffer.from(base64) is intentionally permissive; require canonical
    // base64 so malformed or truncated envelope fields fail closed.
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
      throw new Error("Malformed encrypted envelope.");
    }
    const decoded = Buffer.from(value, "base64");
    if (decoded.toString("base64") !== value) {
      throw new Error("Malformed encrypted envelope.");
    }
    return decoded;
  }

  private assertWrappedKey(value: {
    wrappedKey: Uint8Array;
    keyId: string;
    keyVersion: string;
  }): void {
    if (
      !(value.wrappedKey instanceof Uint8Array) ||
      value.wrappedKey.length === 0 ||
      !value.keyId ||
      !value.keyVersion
    ) {
      throw new Error("Key provider returned invalid wrapped-key metadata.");
    }
  }

  private assertDataKey(value: Uint8Array): void {
    if (!(value instanceof Uint8Array) || value.length !== 32) {
      throw new Error("Key provider returned an invalid data-encryption key.");
    }
  }
}
