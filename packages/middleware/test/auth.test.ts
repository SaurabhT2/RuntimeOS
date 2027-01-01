import { describe, expect, it, vi } from "vitest";
import { isGatewayError } from "@ai-gateway/core-contracts";
import { AuthMiddleware } from "../src/auth.js";
import { fakeTelemetry } from "./fixtures.js";

const tenant = { organizationId: "org-1", workspaceId: "ws-1" };

function middleware(): AuthMiddleware {
  return new AuthMiddleware({
    keys: [{ apiKey: "sk-valid-key-12345", tenant, role: "member" }],
    telemetry: fakeTelemetry(),
  });
}

describe("AuthMiddleware.authenticate", () => {
  it("resolves a valid API key to its configured AuthContext", () => {
    const auth = middleware().authenticate("sk-valid-key-12345");
    expect(auth.tenant).toEqual(tenant);
    expect(auth.role).toBe("member");
  });

  it("never leaks the raw key back out via keyId", () => {
    const auth = middleware().authenticate("sk-valid-key-12345");
    expect(auth.keyId).not.toContain("valid-key-12345");
    expect(auth.keyId).toMatch(/^sk-v\.\.\./);
  });

  it("throws a non-retryable CREDENTIAL_INVALID for an unrecognized key", () => {
    try {
      middleware().authenticate("sk-not-a-real-key");
      expect.unreachable();
    } catch (error) {
      expect(isGatewayError(error)).toBe(true);
      if (isGatewayError(error)) {
        expect(error.code).toBe("CREDENTIAL_INVALID");
        expect(error.retryable).toBe(false);
      }
    }
  });

  it("throws CREDENTIAL_INVALID for a missing key", () => {
    try {
      middleware().authenticate(undefined);
      expect.unreachable();
    } catch (error) {
      expect(isGatewayError(error)).toBe(true);
      if (isGatewayError(error)) {
        expect(error.code).toBe("CREDENTIAL_INVALID");
      }
    }
  });

  it("masks a short key entirely rather than partially revealing it", () => {
    const short = new AuthMiddleware({
      keys: [{ apiKey: "sk-1", tenant, role: "member" }],
      telemetry: fakeTelemetry(),
    });
    expect(short.authenticate("sk-1").keyId).toBe("****");
  });
});

describe("AuthMiddleware.authorize", () => {
  it("allows inference only within a member's granted workspace", () => {
    const auth = middleware();
    const context = auth.authenticate("sk-valid-key-12345");
    expect(() => auth.authorize(context, "inference.execute", tenant)).not.toThrow();
  });

  it("denies unknown actions by default", () => {
    const auth = middleware();
    const context = auth.authenticate("sk-valid-key-12345");
    expect(() => auth.authorize(context, "principal.manage", tenant)).toThrow(/not authorized/);
  });

  it("allows an organization administrator to execute within the organization", () => {
    const auth = new AuthMiddleware({
      keys: [
        { apiKey: "org-admin-key-12345", tenant: { organizationId: "org-1" }, role: "org_admin" },
      ],
      telemetry: fakeTelemetry(),
    });
    const context = auth.authenticate("org-admin-key-12345");
    expect(() =>
      auth.authorize(context, "inference.execute", {
        organizationId: "org-1",
        workspaceId: "ws-any",
      }),
    ).not.toThrow();
  });

  it("allows an organization administrator across subordinate scopes but not across organizations", () => {
    const auth = new AuthMiddleware({
      keys: [
        { apiKey: "org-admin-key-12345", tenant: { organizationId: "org-1" }, role: "org_admin" },
      ],
      telemetry: fakeTelemetry(),
    });
    const context = auth.authenticate("org-admin-key-12345");
    expect(() =>
      auth.authorize(context, "inference.execute", {
        organizationId: "org-1",
        workspaceId: "ws-any",
        projectId: "project-any",
      }),
    ).not.toThrow();
    expect(() =>
      auth.authorize(context, "inference.execute", {
        organizationId: "org-2",
      }),
    ).toThrow(/not authorized/);
  });

  it("emits a redacted authorization denial audit signal", () => {
    const telemetry = fakeTelemetry();
    const auth = new AuthMiddleware({
      keys: [{ apiKey: "audit-key-123456", tenant, role: "member" }],
      telemetry,
    });
    const context = auth.authenticate("audit-key-123456");
    expect(() =>
      auth.authorize(context, "principal.manage", { organizationId: "org-1" }),
    ).toThrow();
    expect(telemetry.log).toHaveBeenCalledWith("warn", "middleware.authorization.denied", {
      action: "principal.manage",
      resourceType: "principal",
      principalType: "legacy",
      keyId: context.keyId,
      reason: "scope_not_granted",
    });
    const fields = vi.mocked(telemetry.log).mock.calls[0]?.[2];
    expect(JSON.stringify(fields)).not.toContain("org-1");
    expect(JSON.stringify(fields)).not.toContain("audit-key-123456");
  });

  it("denies a resource in another organization", () => {
    const context = middleware().authenticate("sk-valid-key-12345");
    expect(() =>
      middleware().authorize(context, "inference.execute", { organizationId: "org-2" }),
    ).toThrow(/not authorized/);
  });

  it("denies a resource in another workspace", () => {
    const context = middleware().authenticate("sk-valid-key-12345");
    expect(() =>
      middleware().authorize(context, "inference.execute", {
        organizationId: "org-1",
        workspaceId: "ws-other",
      }),
    ).toThrow(/not authorized/);
  });

  it("denies a resource in another project or user scope", () => {
    const scoped = new AuthMiddleware({
      keys: [
        {
          apiKey: "scoped-member-key-12345",
          tenant: {
            organizationId: "org-1",
            workspaceId: "ws-1",
            projectId: "project-1",
            userId: "user-1",
          },
          role: "member",
        },
      ],
      telemetry: fakeTelemetry(),
    });
    const context = scoped.authenticate("scoped-member-key-12345");
    expect(() =>
      scoped.authorize(context, "inference.execute", {
        organizationId: "org-1",
        workspaceId: "ws-1",
        projectId: "project-2",
        userId: "user-1",
      }),
    ).toThrow(/not authorized/);
    expect(() =>
      scoped.authorize(context, "inference.execute", {
        organizationId: "org-1",
        workspaceId: "ws-1",
        projectId: "project-1",
        userId: "user-2",
      }),
    ).toThrow(/not authorized/);
  });

  it("denies member inference when no workspace or project grant exists", () => {
    const auth = new AuthMiddleware({
      keys: [{ apiKey: "org-only-key-12345", tenant: { organizationId: "org-1" }, role: "member" }],
      telemetry: fakeTelemetry(),
    });
    const context = auth.authenticate("org-only-key-12345");
    expect(() => auth.authorize(context, "inference.execute", { organizationId: "org-1" })).toThrow(
      /not authorized/,
    );
  });
});
