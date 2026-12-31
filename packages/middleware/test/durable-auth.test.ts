import { describe, expect, it, vi } from "vitest";
import { AuthMiddleware } from "../src/auth.js";
import { fakeTelemetry } from "./fixtures.js";

const apiKey =
  "rtos_11111111-1111-4111-8111-111111111111.abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const principal = {
  keyId: "11111111-1111-4111-8111-111111111111",
  principalId: "22222222-2222-4222-8222-222222222222",
  principalType: "application" as const,
  displayName: "Meeting Intelligence",
  enabled: true,
  grants: [
    {
      grantId: "33333333-3333-4333-8333-333333333333",
      organizationId: "org-r04",
      workspaceId: "workspace-r04",
      projectId: "project-r04",
      permission: "inference.execute",
    },
  ],
};

describe("AuthMiddleware durable service identity", () => {
  it("resolves a service principal and its scoped permission from the durable store", async () => {
    const identityStore = { authenticate: vi.fn().mockResolvedValue(principal) };
    const auth = new AuthMiddleware({
      keys: [],
      telemetry: fakeTelemetry(),
      identityStore,
      audience: "runtimeos.gateway",
    });
    const context = await auth.authenticateAsync(apiKey, {
      organizationId: "org-r04",
      workspaceId: "workspace-r04",
      projectId: "project-r04",
    });
    expect(identityStore.authenticate).toHaveBeenCalledWith(apiKey, "runtimeos.gateway");
    expect(context).toMatchObject({
      principalId: principal.principalId,
      principalType: "application",
      key¶»§q«^