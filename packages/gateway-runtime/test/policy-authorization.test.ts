import { describe, expect, it } from "vitest";
import type { AuthContext } from "@ai-gateway/middleware";
import { toPolicyAuthorizationContext } from "../src/policy-authorization.js";

describe("toPolicyAuthorizationContext", () => {
  it("maps a durable application principal and its already-authorized actions", () => {
    const auth: AuthContext = {
      tenant: { organizationId: "org-1", workspaceId: "ws-1" },
      principalId: "app-1",
      principalType: "application",
      permissions: ["inference.execute", "credential.resolve"],
      keyId: "key-1",
    };
    expect(toPolicyAuthorizationContext(auth, auth.tenant)).toEqual({
      principalId: "app-1",
      principalType: "application",
      keyId: "key-1",
      tenant: { organizationId: "org-1", workspaceId: "ws-1" },
      authorizedActions: ["inference.execute", "credential.resolve"],
    });
  });

  it("does not grant application credential resolution to human principals", () => {
    const auth: AuthContext = {
      tenant: { organizationId: "org-1", userId: "user-1" },
      principalId: "user-1",
      principalType: "user",
      role: "member",
      permissions: [],
      keyId: "key-2",
    };
    expect(toPolicyAuthorizationContext(auth, auth.tenant).authorizedActions).toEqual([
      "inference.execute",
    ]);
  });

  it("uses the authenticated tenant user identity for legacy human-key compatibility", () => {
    const auth: AuthContext = {
      tenant: { organizationId: "org-1", userId: "user-legacy" },
      role: "member",
      keyId: "legacy-key-id",
    };
    const context = toPolicyAuthorizationContext(auth, auth.tenant);
    expect(context.principalId).toBe("user-legacy");
    expect(context.principalType).toBe("user");
  });
});
