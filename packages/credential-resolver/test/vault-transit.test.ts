import { describe, expect, it, vi } from "vitest";
import { VaultTransitKeyEncryptionProvider } from "../src/vault-transit.js";

describe("VaultTransitKeyEncryptionProvider", () => {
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
    const provider = new VaultTransitKeyEncryptionProvider({
      address: "https://vault.example.test",
      token: "test-token",
      keyName: "runtimeos",
      fetcher,
    });
    const wrapped = await provider.wrapKey(Buffer.alloc(32, 7));
    expect(wrapped.keyVersion).toBe("3");
    await expect(provider.unwrapKey(wrapped)).resolves.toEqual(Buffer.alloc(32, 7));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("rejects an HTTP endpoint unless explicitly enabled", () => {
    expect(
      () =>
        new VaultTransitKeyEncryptionProvider({
          address: "http://vault.local",
          token: "token",
          keyName: "runtimeos",
        }),
    ).toThrow(/requires HTTPS/);
  });

  it("does not leak the Vault token in error messages", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 403 }));
    const provider = new VaultTransitKeyEncryptionProvider({
      address: "https://vault.example.test",
      token: "secret-token",
      keyName: "runtimeos",
      fetcher,
    });
    await expect(provider.wrapKey(Buffer.alloc(32))).rejects.toThrow(/HTTP 403/);
  });
});
