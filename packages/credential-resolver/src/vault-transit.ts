import { randomBytes, timingSafeEqual } from "node:crypto";
import type { KeyEncryptionProvider } from "./envelope-encryption.js";

export interface VaultTransitOptions {
  address: string;
  token: string;
  keyName: string;
  namespace?: string;
  /** Permit HTTP only for isolated local development. */
  allowInsecureHttp?: boolean;
  fetcher?: typeof fetch;
}

/** HashiCorp Vault Transit adapter for envelope-encryption key wrapping.
 * The Vault token is held only in memory and is never included in errors. */
export class VaultTransitKeyEncryptionProvider implements KeyEncryptionProvider {
  private readonly baseUrl: URL;
  private readonly fetcher: typeof fetch;

  constructor(private readonly options: VaultTransitOptions) {
    this.baseUrl = new URL(options.address);
    if (this.baseUrl.protocol !== "https:" && !options.allowInsecureHttp) {
      throw new Error("Vault Transit requires HTTPS outside explicitly enabled local development.");
    }
    if (!options.token.trim() || !options.keyName.trim()) {
      throw new Error("Vault Transit token and key name are required.");
    }
    this.fetcher = options.fetcher ?? fetch;
  }

  /**
   * Proves that the configured Vault endpoint, token and Transit key can
   * actually encrypt and decrypt a 256-bit DEK. Production composition roots
   * must call this before opening their network listener.
   */
  async verifyAvailability(): Promise<void> {
    const probe = randomBytes(32);
    let unwrapped: Uint8Array | undefined;
    try {
      const wrapped = await this.wrapKey(probe);
      unwrapped = await this.unwrapKey(wrapped);
      if (unwrapped.length !== probe.length || !timingSafeEqual(probe, unwrapped)) {
        throw new Error("Vault Transit readiness check returned a mismatched key.");
      }
    } finally {
      probe.fill(0);
      unwrapped?.fill(0);
    }
  }

  async wrapKey(dataEncryptionKey: Uint8Array): Promise<{
    wrappedKey: Uint8Array;
    keyId: string;
    keyVersion: string;
  }> {
    if (dataEncryptionKey.byteLength !== 32) {
      throw new Error("Vault Transit only accepts 256-bit envelope data keys.");
    }
    const data = await this.request("encrypt", {
      plaintext: Buffer.from(dataEncryptionKey).toString("base64"),
    });
    const ciphertext = requiredString(data.ciphertext, "ciphertext");
    const version = parseVaultVersion(ciphertext);
    return {
      wrappedKey: Buffer.from(ciphertext, "utf8"),
      keyId: this.options.keyName,
      keyVersion: String(version),
    };
  }

  async unwrapKey(input: {
    wrappedKey: Uint8Array;
    keyId: string;
    keyVersion: string;
  }): Promise<Uint8Array> {
    if (input.keyId !== this.options.keyName) {
      throw new Error("Vault Transit key reference does not match the configured key.");
    }
    const ciphertext = Buffer.from(input.wrappedKey).toString("utf8");
    const version = parseVaultVersion(ciphertext);
    if (String(version) !== input.keyVersion) {
      throw new Error("Vault Transit key version metadata does not match the wrapped key.");
    }
    const data = await this.request("decrypt", { ciphertext });
    const plaintext = requiredString(data.plaintext, "plaintext");
    const key = Buffer.from(plaintext, "base64");
    if (key.length !== 32 || key.toString("base64") !== plaintext) {
      key.fill(0);
      throw new Error("Vault Transit returned an invalid envelope data key.");
    }
    return key;
  }

  private async request(
    operation: "encrypt" | "decrypt",
    body: Record<string, string>,
  ): Promise<Record<string, unknown>> {
    const url = new URL(
      `/v1/transit/${operation}/${encodeURIComponent(this.options.keyName)}`,
      this.baseUrl,
    );
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "x-vault-token": this.options.token,
    };
    if (this.options.namespace) headers["x-vault-namespace"] = this.options.namespace;
    let response: Response;
    try {
      response = await this.fetcher(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new Error("Vault Transit request failed before a response was received.");
    }
    if (!response.ok) {
      throw new Error(`Vault Transit ${operation} failed with HTTP ${response.status}.`);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new Error("Vault Transit returned malformed JSON.");
    }
    if (typeof payload !== "object" || payload === null || !("data" in payload)) {
      throw new Error("Vault Transit returned an invalid response.");
    }
    const data = (payload as { data?: unknown }).data;
    if (typeof data !== "object" || data === null) {
      throw new Error("Vault Transit returned an invalid data object.");
    }
    return data as Record<string, unknown>;
  }
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Vault Transit response omitted ${field}.`);
  }
  return value;
}
function parseVaultVersion(ciphertext: string): number {
  const match = /^vault:v([1-9][0-9]*):/.exec(ciphertext);
  if (!match) throw new Error("Vault Transit returned an unsupported ciphertext version.");
  return Number(match[1]);
}
