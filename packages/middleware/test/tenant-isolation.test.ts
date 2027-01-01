import { describe, expect, it } from "vitest";
import { resolveAuthenticatedTenant } from "../src/tenant.js";

describe("authenticated tenant binding", () => {
  const authenticated = {
    organizationId: "org-a",
    workspaceId: "workspace-a",
    projectId: "project-a",
    userId: "user-a",
  };

  it("inherits the complete trusted scope when the request omits optional scope fields", () => {
    expect(resolveAuthenticatedTenant({ organizationId: "org-a" }, authenticated)).toEqual(
      authenticated,
    );
  });

  it.each([
    ["organization", { organizationId: "org-b" }],
    ["workspace", { organizationId: "org-a", workspaceId: "workspace-b" }],
    ["project", { organizationId: "org-a", workspaceId: "workspace-a", projectId: "project-b" }],
    [
      "user",
      {
        organizationId: "org-a",
        workspaceId: "workspace-a",
        projectId: "project-a",
        userId: "user-b",
      },
    ],
  ])("rejects a caller assertion that changes the authenticated %s", (_scope, requested) => {
    expect(() => resolveAuthenticatedTenant(requested, authenticated)).toThrowError(
      expect.objectContaining({ code: "FORBIDDEN" }),
    );
  });

  it("does not allow an application principal to add a human user identity", () => {
    const applicationTenant = {
      organizationId: "org-a",
      workspaceId: "workspace-a",
      projectId: "project-a",
    };
    expect(() =>
      resolveAuthenticatedTenant(
        { ...applicationTenant, userId: "victim-user" },
        applicationTenant,
      ),
    ).toThrowError(expect.objectContaining({ code: "FORBIDDEN" }));
  });
});
