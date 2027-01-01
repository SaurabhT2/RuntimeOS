import { describe, expect, it } from "vitest";
import { InMemoryModelStore } from "@ai-gateway/model-registry";
import { bootstrap as bootstrapRuntime } from "../src/bootstrap.js";
import { InMemoryBudgetLedger } from "@ai-gateway/budget-governance";
import { fakeAdapter, TEST_MODEL_SEED, testRuntimeConfig } from "../src/testing/fixtures.js";

// EM-10: a couple of this file's new tests call `app.orchestrator.execute`/
// `app.pipelineOrchestrator.executePipeline` for real (not just asserting
// `GatewayApp`'s shape), which reaches `PlatformScopeResolver` â€” set the
// same platform-key env vars `src/testing/test-server.ts` already sets for
// the full-HTTP-stack integration tests, so credential resolution succeeds
// here too, independent of whichever provider adapters (fake or real) are
// configured for a given test.
process.env.TEST_GROQ_PLATFORM_API_KEY ??= "test-platform-key-groq";
process.env.TEST_NIM_PLATFORM_API_KEY ??= "test-platform-key-nim";

const TEST_AUTHORIZATION = {
  principalId: "test-principal",
  principalType: "application" as const,
  keyId: "test-key-id",
  tenant: { organizationId: "org-1" },
  authorizedActions: ["inference.execute", "credential.resolve"],
};

// Use an explicitly marked in-memory test double for enforcing-mode tests.
// This is test-only and does not imply production durability.
function bootstrap(
  config: Parameters<typeof bootstrapRuntime>[0],
  overrides: Parameters<typeof bootstrapRuntime>[1] = {},
) {
  return bootstrapRunti¶»§q«^