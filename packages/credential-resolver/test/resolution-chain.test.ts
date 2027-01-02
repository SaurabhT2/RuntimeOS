import { describe, expect, it } from "vitest";
import { DefaultResolutionChain, type CredentialFallbackPolicy } from "../src/resolution-chain.js";
import { PlatformScopeResolver, DbScopeResolver } from "../src/scope-resolvers.js";
import { EnvSecretSource } from "../src/sources/env-secret-source.js";
import { DbSecretSource } from "../src/sources/db-secret-source.js";
import { InMemoryCredentialStore } from "../src/store/credential-store.js";
import { AesGcmEncryptor, generateEncryptionKey } from "../src/encryption.js";
import type { TenantContext } from "../src/types.js";
import type { CredentialScope } from "@ai-gateway/config";

const tenant: TenantContext = { organizationId: "org-a", workspaceId: "ws-a", userId: "user-a" };
const DEFAULT_PRIORITY: CredentialScope[] = [
  "user",
  "project",
  "workspace",
  "organization",
  "platform",
];

function buildChain(fallbackPolicy?: CredentialFallbackPolicy) {
  const store = new InMemoryCredentialStore();
  const encryptor = new AesGcmEncryptor(generateEncryptionKey());
  process.env.GROQ_PLATFORM_KEY = "sk-platform";

  const chain = new DefaultResolutionChain({
    resolvers: [
      new DbScopeResolver("user", store),
      new DbScopeResolver("project", store),
      new DbScopeResolver("workspace", store),
      new DbScopeResolver("organization", store),
      new PlatformScopeResolver({ groq: "GROQ_PLATFORM_KEY" }),
    ],
    sources: [new EnvSecretSource(), new DbSecretSource(store, encryptor)],
    priority: DEFAULT¶»§q«^