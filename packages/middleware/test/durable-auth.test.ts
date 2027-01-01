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
    {
      grantId: "44444444-4444-4444-8444-444444444444",
      organizationId: "org-r04",
      workspaceId: "workspace-r04",
      projectId: "project-r04",
      permission: "credential.resolve",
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
      keyId: principal.keyId,
      tenant: {
        organizationId: "org-r04",
        workspaceId: "workspace-r04",
        projectId: "project-r04",
      },
      permissions: ["inference.execute", "credential.resolve"],
    });
    expect(context.tenant.userId).toBeUndefined();
    expect(() => auth.authorizeExecution(context, context.tenant)).not.toThrow();
  });

  it("does not fall back to environment keys when durable identity is configured", async () => {
    const identityStore = { authenticate: vi.fn().mockResolvedValue(null) };
    const auth = new AuthMiddleware({
      keys: [{ apiKey, tenant: { organizationId: "org-r04" }, role: "org_admin" }],
      telemetry: fakeTelemetry(),
      identityStore,
    });
    await expect(
      auth.authenticateAsync(apiKey, { organizationId: "org-r04" }),
    ).rejects.toMatchObject({
      code: "CREDENTIAL_INVALID",
    });
    expect(() => auth.authenticate(apiKey)).toThrowError(
      /asynchronous principal authentication is required/,
    );
  });

  it("fails closed when a tenant assertion matches multiple grants", async () => {
    const identityStore = {
      authenticate: vi.fn().mockResolvedValue({
        ...principal,
        grants: [
          principal.grants[0],
          {
            ...principal.grants[0],
            grantId: "44444444-4444-4444-8444-444444444444",
            workspaceId: "workspace-other",
          },
        ],
      }),
    };
    const auth = new AuthMiddleware({ keys: [], telemetry: fakeTelemetry(), identityStore });
    await expect(
      auth.authenticateAsync(apiKey, { organizationId: "org-r04" }),
    ).rejects.toMatchObject({
      code: "CREDENTIAL_INVALID",
    });
  });

  it("does not accept caller-supplied human identity for an application principal", async () => {
    const auth = new AuthMiddleware({
      keys: [],
      telemetry: fakeTelemetry(),
      identityStore: { authenticate: vi.fn().mockResolvedValue(principal) },
    });
    await expect(
      auth.authenticateAsync(apiKey, {
        organizationId: "org-r04",
        workspaceId: "workspace-r04",
        projectId: "project-r04",
        userId: "human-user-assertion",
      }),
    ).rejects.toMatchObject({ code: "CREDENTIAL_INVALID" });
  });

  it("requires explicit inference.execute permission for an application principal", async () => {
    const auth = new AuthMiddleware({
      keys: [],
      telemetry: fakeTelemetry(),
      identityStore: {
        authenticate: vi.fn().mockResolvedValue({
          ...principal,
          grants: [{ ...principal.grants[0], permission: "usage.read" }],
        }),
      },
    });
    const context = await auth.authenticateAsync(apiKey, {
      organizationId: "org-r04",
      workspaceId: "workspace-r04",
      projectId: "project-r04",
    });
    expect(() => auth.authorize(context, "inference.execute", context.tenant)).toThrow();
  });
});
