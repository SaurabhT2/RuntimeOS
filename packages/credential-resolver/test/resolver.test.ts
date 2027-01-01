import { describe, expect, it, vi } from "vitest";
import { GatewayError } from "@ai-gateway/core-contracts";
import { DefaultCredentialResolver, registerCredential } from "../src/resolver.js";
import { DefaultResolutionChain } from "../src/resolution-chain.js";
import { DbScopeResolver } from "../src/scope-resolvers.js";
import { DbSecretSource } from "../src/sources/db-secret-source.js";
import { InMemoryCredentialStore } from "../src/store/credential-store.js";
import { AesGcmEncryptor, generateEncryptionKey } from "../src/encryption.js";
import type { AuditLogger, AuditEvent } from "../src/audit.js";
import type { TenantContext } from "../src/types.js";
import type { CredentialScope } from "@ai-gateway/config";

const tenant: TenantContext = { organizationId: "org-a", workspaceId: "ws-a" };
const PRIORITY: CredentialScope[] = ["user", "project", "workspace", "organization", "platform"];

function recordingAuditLogger(): AuditLogger & { events: Omit<AuditEvent, "timestamp">[] } {
  const events: Omit<AuditEvent, "timestamp">[] = [];
  return {
    events,
    record(event) {
      events.push(event);
    },
  };
}

describe("DefaultCredentialResolver", () => {
  it("audits the permitted fallback path when a more-specific owner has no key", async () => {
    const store = new InMemoryCredentialStore();
    const encryptor = new AesGcmEncryptor(generateEncryptionKey());
    const scopedTenant: TenantContext = { ...tenant, userId: "user-a" };
    await store.put({
      scope¶»§q«^