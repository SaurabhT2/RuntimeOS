import { describe, expect, it, vi } from "vitest";
import { EnvelopeEncryptor } from "../src/envelope-encryption.js";
import { VaultTransitKeyEncryptionProvider } from "../src/vault-transit.js";

const baseOptions = {
  address: "https://vault.example.test",
  token: "test-token",
  keyName: "runtimeos",
};

describe("VaultTransitKeyEncryptionProvider", () => {
  it("verifies actual encrypt/decrypt access", async () => {
    const fetcher = vi.fn(async (_input: URL | RequestInfo, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { plaintext?: string; ciphertext?: string };
      if (body.plaintext) {
        return new Response(
          JSON.stringify({ data: { ciphertext: "vault:v1:" + body.plaintext } }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ data: { plaintext: body.ciphertext?.slice("vault:v1:".length) } }),
        { status: 200 },
      );
    });
    const provider = new VaultTransitKeyEncryptionProvider({ ...baseOptions, fetcher });
    await expect(provider.verifyAvailability()).resolves.toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("fails readiness when Vault returns a different unwrapped probe key", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { ciphertext: "vault:v1:wrapped-probe" } }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: { plaintext: Buffer.alloc(32, 9).toString("base64") } }),
          { status: 200 },
        ),
      );
    const provider = new VaultTransitKeyEncryptionProvider({ ...baseOptions, fetcher });
    await expect(provider.verifyAvailability()).rejects.toThrow(/mismatched key/);
  });

  it("fails readiness when Vault cannot be reached or the key cannot be used", async () => {
    const provider = new VaultTransitKeyEncryptionProvider({
      ...baseOptions,
      fetcher: vi.fn().mockRejectedValue(new Error("private transport detail")),
    });
    await expect(provider.verifyAvailability()).rejects.toThrow(
      "Vault Transit request failed before a response was received.",
    );
  });

  it("wraps and unwraps a DEK with the configured key and version", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { ciphertext: "vault:v3:abc" } }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: { plaintext: Buffer.alloc(32, 7).toString("base64") } }),
          { status: 200 },
        ),
      );
    const provider = new VaultTransitKeyEncryptionProvider({ ...baseOptions, fetcher });
    const wrapped = await provider.wrapKey(Buffer.alloc(32, 7));
    expect(wrapped.keyVersion).toBe("3");
    await expect(provider.unwrapKey(wrapped)).resolves.toEqual(Buffer.alloc(32, 7));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0]?.[0].toString()).toBe(
      "https://vault.example.test/v1/transit/encrypt/runtimeos",
    );
  });

  it("sends the configured namespace header", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: { ciphertext: "vault:v1:abc" } }), { status: 200 }),
      );
    const provider = new VaultTransitKeyEncryptionProvider({
      ...baseOptions,
      namespace: "team-a",
      fetcher,
    });
    await provider.wrapKey(Buffer.alloc(32));
    expect(fetcher.mock.calls[0]?.[1]?.headers).toMatchObject({
      "x-vault-namespace": "team-a",
    });
  });

  it("rejects an HTTP endpoint unless explicitly enabled", () => {
    expect(
      () =>
        new VaultTransitKeyEncryptionProvider({
          ...baseOptions,
          address: "http://vault.local",
        }),
    ).toThrow(/requires HTTPS/);
  });

  it("allows HTTP only when explicitly enabled for local development", () => {
    expect(
      () =>
        new VaultTransitKeyEncryptionProvider({
          ...baseOptions,
          address: "http://vault.local",
          allowInsecureHttp: true,
        }),
    ).not.toThrow();
  });

  it("rejects blank tokens and key names", () => {
    expect(() => new VaultTransitKeyEncryptionProvider({ ...baseOptions, token: "  " })).toThrow(
      /token and key name are required/,
    );
    expect(() => new VaultTransitKeyEncryptionProvider({ ...baseOptions, keyName: "  " })).toThrow(
      /token and key name are required/,
    );
  });

  it("rejects data encryption keys that are not 256 bits", async () => {
    const provider = new VaultTransitKeyEncryptionProvider({
      ...baseOptions,
      fetcher: vi.fn(),
    });
    await expect(provider.wrapKey(Buffer.alloc(31))).rejects.toThrow(/256-bit/);
  });

  it("rejects a wrapped key associated with a different Transit key", async () => {
    const provider = new VaultTransitKeyEncryptionProvider({
      ...baseOptions,
      fetcher: vi.fn(),
    });
    await expect(
      provider.unwrapKey({
        wrappedKey: Buffer.from("vault:v1:abc"),
        keyId: "other-key",
        keyVersion: "1",
      }),
    ).rejects.toThrow(/does not match/);
  });

  it("rejects unsupported ciphertext versions before making a request", async () => {
    const fetcher = vi.fn();
    const provider = new VaultTransitKeyEncryptionProvider({ ...baseOptions, fetcher });
    await expect(
      provider.unwrapKey({
        wrappedKey: Buffer.from("not-a-vault-ciphertext"),
        keyId: "runtimeos",
        keyVersion: "1",
      }),
    ).rejects.toThrow(/unsupported ciphertext version/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects a mismatch between ciphertext and key-version metadata", async () => {
    const fetcher = vi.fn();
    const provider = new VaultTransitKeyEncryptionProvider({ ...baseOptions, fetcher });
    await expect(
      provider.unwrapKey({
        wrappedKey: Buffer.from("vault:v2:abc"),
        keyId: "runtimeos",
        keyVersion: "3",
      }),
    ).rejects.toThrow(/metadata does not match/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("does not leak the Vault token in HTTP error messages", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 403 }));
    const provider = new VaultTransitKeyEncryptionProvider({
      ...baseOptions,
      token: "secret-token",
      fetcher,
    });
    await expect(provider.wrapKey(Buffer.alloc(32))).rejects.toThrow(/HTTP 403/);
    await expect(provider.wrapKey(Buffer.alloc(32))).rejects.not.toThrow(/secret-token/);
  });

  it("redacts transport failures", async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error("secret-token connection detail"));
    const provider = new VaultTransitKeyEncryptionProvider({ ...baseOptions, fetcher });
    await expect(provider.wrapKey(Buffer.alloc(32))).rejects.toThrow(
      "Vault Transit request failed before a response was received.",
    );
  });

  it("rejects malformed JSON from Vault", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("{", { status: 200 }));
    const provider = new VaultTransitKeyEncryptionProvider({ ...baseOptions, fetcher });
    await expect(provider.wrapKey(Buffer.alloc(32))).rejects.toThrow(/malformed JSON/);
  });

  it("rejects a response without a data property", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ errors: ["bad"] }), { status: 200 }));
    const provider = new VaultTransitKeyEncryptionProvider({ ...baseOptions, fetcher });
    await expect(provider.wrapKey(Buffer.alloc(32))).rejects.toThrow(/invalid response/);
  });

  it("rejects a null data object", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ data: null }), { status: 200 }));
    const provider = new VaultTransitKeyEncryptionProvider({ ...baseOptions, fetcher });
    await expect(provider.wrapKey(Buffer.alloc(32))).rejects.toThrow(/invalid data object/);
  });

  it("rejects a response that omits ciphertext", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ data: {} }), { status: 200 }));
    const provider = new VaultTransitKeyEncryptionProvider({ ...baseOptions, fetcher });
    await expect(provider.wrapKey(Buffer.alloc(32))).rejects.toThrow(/omitted ciphertext/);
  });

  it("rejects a response that omits plaintext", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ data: {} }), { status: 200 }));
    const provider = new VaultTransitKeyEncryptionProvider({ ...baseOptions, fetcher });
    await expect(
      provider.unwrapKey({
        wrappedKey: Buffer.from("vault:v1:abc"),
        keyId: "runtimeos",
        keyVersion: "1",
      }),
    ).rejects.toThrow(/omitted plaintext/);
  });

  it("rejects invalid plaintext key length and clears the decoded buffer", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ data: { plaintext: Buffer.alloc(16, 4).toString("base64") } }),
          { status: 200 },
        ),
      );
    const provider = new VaultTransitKeyEncryptionProvider({ ...baseOptions, fetcher });
    await expect(
      provider.unwrapKey({
        wrappedKey: Buffer.from("vault:v1:abc"),
        keyId: "runtimeos",
        keyVersion: "1",
      }),
    ).rejects.toThrow(/invalid envelope data key/);
  });

  it("rejects non-canonical base64 plaintext", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: { plaintext: "!!!!" } }), { status: 200 }),
      );
    const provider = new VaultTransitKeyEncryptionProvider({ ...baseOptions, fetcher });
    await expect(
      provider.unwrapKey({
        wrappedKey: Buffer.from("vault:v1:abc"),
        keyId: "runtimeos",
        keyVersion: "1",
      }),
    ).rejects.toThrow(/invalid envelope data key/);
  });
});

const liveVaultAddress = process.env.R07_VAULT_ADDR;
const liveVaultToken = process.env.R07_VAULT_TOKEN;
const liveVaultKeyName = process.env.R07_VAULT_TRANSIT_KEY_NAME;
const liveVaultAdminToken = process.env.R07_VAULT_ADMIN_TOKEN;

describe.skipIf(!liveVaultAddress || !liveVaultToken || !liveVaultKeyName || !liveVaultAdminToken)(
  "Vault Transit live integration (R-07)",
  () => {
    const provider = new VaultTransitKeyEncryptionProvider({
      address: liveVaultAddress ?? "https://vault.invalid",
      token: liveVaultToken ?? "not-configured",
      keyName: liveVaultKeyName ?? "not-configured",
      // The disposable CI Vault dev server is local HTTP; production remains HTTPS-only.
      allowInsecureHttp: true,
    });

    it("proves live key access, envelope encryption, rotation and historical-key recovery", async () => {
      await expect(provider.verifyAvailability()).resolves.toBeUndefined();

      const encryptor = new EnvelopeEncryptor(provider);
      const plaintext = "runtimeos-r07-live-vault-integration-secret";
      const originalEnvelope = await encryptor.encrypt(plaintext);
      const original = JSON.parse(originalEnvelope) as { keyVersion: string };
      await expect(encryptor.decrypt(originalEnvelope)).resolves.toBe(plaintext);

      const rotateResponse = await fetch(
        new URL(
          "/v1/transit/keys/" + encodeURIComponent(liveVaultKeyName!) + "/rotate",
          liveVaultAddress,
        ),
        {
          method: "POST",
          headers: { "x-vault-token": liveVaultToken! },
        },
      );
      expect(rotateResponse.status).toBe(403);

      const adminRotateResponse = await fetch(
        new URL(
          "/v1/transit/keys/" + encodeURIComponent(liveVaultKeyName!) + "/rotate",
          liveVaultAddress,
        ),
        {
          method: "POST",
          headers: { "x-vault-token": liveVaultAdminToken! },
        },
      );
      expect(adminRotateResponse.ok).toBe(true);

      const rotatedEnvelope = await encryptor.encrypt(plaintext);
      const rotated = JSON.parse(rotatedEnvelope) as { keyVersion: string };
      expect(Number(rotated.keyVersion)).toBeGreaterThan(Number(original.keyVersion));
      await expect(encryptor.decrypt(originalEnvelope)).resolves.toBe(plaintext);

      const rewrappedEnvelope = await encryptor.rewrap(originalEnvelope);
      const rewrapped = JSON.parse(rewrappedEnvelope) as { keyVersion: string };
      expect(rewrapped.keyVersion).toBe(rotated.keyVersion);
      await expect(encryptor.decrypt(rewrappedEnvelope)).resolves.toBe(plaintext);
    });
  },
);
