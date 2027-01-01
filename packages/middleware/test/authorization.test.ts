import { describe, expect, it } from "vitest";
import {
  AuthorizationService,
  AUTHORIZATION_ACTIONS,
  type ResourceType,
} from "../src/authorization.js";
import type { AuthContext, TenantContext } from "../src/types.js";

const service = new AuthorizationService();
const org: TenantContext = { organizationId: "org-a" };
const workspace: TenantContext = { organizationId: "org-a", workspaceId: "ws-a" };
const project: TenantContext = { ...workspace, projectId: "pr-a" };
const otherWorkspace: TenantContext = { organizationId: "org-a", workspaceId: "ws-b" };
const otherOrg: TenantContext = { organizationId: "org-b", workspaceId: "ws-a" };

function human(
  role: "org_admin" | "workspace_admin" | "member",
  tenant: TenantContext,
  principalId = "user-a",
): AuthContext {
  return { tenant, role, principalId, principalType: "user", keyId: "key-a" };
}
function application(tenant: TenantContext, permissions: string[]): AuthContext {
  return {
    tenant,
    principalId: "app-a",
    principalType: "application",
    permissions,
    keyId: "key-app",
  };
}
function allow(
  context: AuthContext,
  action: string,
  tenant: TenantContext,
  resourceType: ResourceType,
  ownerPrincipalId?: string,
): void {
  service.authorize(context, {
    action,
    tenant,
    resourceType,
    ...(ownerPrincipalId ? { ownerPrincipalId } : {}),
  });
}
function deny(fn: () => void): void {
  expect(fn).toThrow(/not authorized/);
}

describe("AuthorizationService — complete action/resource RBAC", () => {
  it("declares the complete ADR-0030 action set", () => {
    expect(AUTHORIZATION_ACTIONS).toEqual([
      "inference.execute",
      "execution.read_own",
      "usage.read_own",
      "usage.read_organization",
      "usage.read_workspace",
      "policy.manage_organization",
      "policy.manage_workspace",
      "project.manage",
      "gateway_key.manage_organization",
      "gateway_key.manage_workspace",
      "credential.resolve",
      "credential.manage_organization",
      "credential.manage_workspace",
      "credential.manage",
      "audit.read_organization",
      "audit.read_workspace",
      "principal.manage",
    ]);
  });

  it("enforces inference execution by role and assigned scope", () => {
    allow(human("org_admin", org), "inference.execute", project, "inference");
    allow(human("workspace_admin", workspace), "inference.execute", project, "inference");
    allow(human("member", project), "inference.execute", project, "inference");
    allow(human("member", workspace), "inference.execute", project, "inference");
    deny(() => allow(human("member", workspace), "inference.execute", otherWorkspace, "inference"));
    deny(() =>
      allow(human("workspace_admin", workspace), "inference.execute", otherOrg, "inference"),
    );
    deny(() => allow(human("member", org), "inference.execute", project, "inference"));
  });

  it("allows a human organization administrator to manage organization resources without attributing them to a user", () => {
    allow(human("org_admin", { ...org, userId: "user-a" }), "principal.manage", org, "principal");
  });

  it("enforces organization, workspace and project administration boundaries", () => {
    allow(human("org_admin", org), "policy.manage_organization", org, "organization_policy");
    deny(() =>
      allow(
        human("workspace_admin", workspace),
        "policy.manage_organization",
        org,
        "organization_policy",
      ),
    );
    allow(human("org_admin", org), "policy.manage_workspace", workspace, "workspace_policy");
    allow(
      human("workspace_admin", workspace),
      "policy.manage_workspace",
      workspace,
      "workspace_policy",
    );
    deny(() =>
      allow(
        human("workspace_admin", workspace),
        "policy.manage_workspace",
        otherWorkspace,
        "workspace_policy",
      ),
    );
    allow(human("workspace_admin", workspace), "project.manage", project, "project");
    deny(() => allow(human("member", workspace), "project.manage", project, "project"));
    allow(
      { ...human("member", workspace), permissions: ["project.manage"] },
      "project.manage",
      project,
      "project",
    );
  });

  it("enforces usage, key, credential, audit and principal role matrix", () => {
    allow(human("org_admin", org), "usage.read_organization", org, "usage");
    deny(() => allow(human("workspace_admin", workspace), "usage.read_organization", org, "usage"));
    allow(human("workspace_admin", workspace), "usage.read_workspace", workspace, "usage");
    allow(
      human("org_admin", org),
      "gateway_key.manage_workspace",
      workspace,
      "workspace_gateway_key",
    );
    allow(
      human("workspace_admin", workspace),
      "gateway_key.manage_workspace",
      workspace,
      "workspace_gateway_key",
    );
    deny(() =>
      allow(
        human("member", workspace),
        "gateway_key.manage_workspace",
        workspace,
        "workspace_gateway_key",
      ),
    );
    allow(human("org_admin", org), "credential.manage_organization", org, "credential");
    allow(
      human("workspace_admin", workspace),
      "credential.manage_workspace",
      workspace,
      "credential",
    );
    allow(human("org_admin", org), "audit.read_workspace", workspace, "workspace_audit");
    deny(() =>
      allow(
        human("workspace_admin", workspace),
        "audit.read_organization",
        org,
        "organization_audit",
      ),
    );
    allow(human("org_admin", org), "principal.manage", org, "principal");
    deny(() => allow(human("workspace_admin", workspace), "principal.manage", org, "principal"));
  });

  it("requires ownership for own execution and usage records", () => {
    const user = human("member", project);
    allow(user, "execution.read_own", project, "execution", "user-a");
    allow(user, "usage.read_own", project, "usage", "user-a");
    deny(() => allow(user, "execution.read_own", project, "execution", "user-b"));
    deny(() => allow(human("member", project), "usage.read_own", project, "usage"));
  });

  it("keeps application principals on explicit action grants only", () => {
    const app = application(workspace, [
      "inference.execute",
      "usage.read_own",
      "execution.read_own",
    ]);
    deny(() => allow(app, "inference.execute", project, "inference"));
    allow(app, "inference.execute", workspace, "inference");
    allow(app, "usage.read_own", workspace, "usage", "app-a");
    allow(app, "execution.read_own", workspace, "execution", "app-a");
    deny(() => allow(app, "policy.manage_workspace", workspace, "workspace_policy"));
    deny(() => allow(app, "inference.execute", otherWorkspace, "inference"));
    deny(() =>
      allow(application(org, ["inference.execute"]), "inference.execute", project, "inference"),
    );
  });

  it("does not transfer an application's explicit grants to another application in the same tenant", () => {
    const appA = application(project, ["inference.execute", "credential.resolve"]);
    const appB = {
      ...application(project, ["inference.execute"]),
      principalId: "app-b",
    };
    allow(appA, "credential.resolve", project, "credential");
    deny(() => allow(appB, "credential.resolve", project, "credential"));
  });

  it("prevents application principals from asserting a human user identity", () => {
    const app = application(project, ["inference.execute"]);
    deny(() => allow(app, "inference.execute", { ...project, userId: "user-victim" }, "inference"));
  });

  it("rejects unknown actions, mismatched resource types and malformed scopes", () => {
    deny(() => allow(human("org_admin", org), "unknown.action", org, "inference"));
    deny(() => allow(human("org_admin", org), "inference.execute", org, "principal"));
    deny(() =>
      allow(human("org_admin", org), "policy.manage_workspace", project, "workspace_policy"),
    );
    deny(() =>
      allow(
        human("org_admin", org),
        "project.manage",
        { organizationId: "org-a", projectId: "pr-a" },
        "project",
      ),
    );
  });

  it("does not let narrow grants authorize parent or sibling scopes", () => {
    const scoped = human("org_admin", project);
    deny(() => allow(scoped, "inference.execute", workspace, "inference"));
    deny(() => allow(scoped, "inference.execute", { ...project, projectId: "pr-b" }, "inference"));
  });

  it("allows explicit human permissions without widening the authenticated scope", () => {
    const scoped = { ...human("member", workspace), permissions: ["project.manage"] };
    allow(scoped, "project.manage", project, "project");
    deny(() => allow(scoped, "project.manage", { ...project, workspaceId: "ws-b" }, "project"));
  });
});

describe("AuthorizationService — exhaustive application grant/resource pairing", () => {
  const cases = [
    ["inference.execute", "inference", project],
    ["execution.read_own", "execution", project],
    ["usage.read_own", "usage", project],
    ["usage.read_organization", "usage", org],
    ["usage.read_workspace", "usage", workspace],
    ["policy.manage_organization", "organization_policy", org],
    ["policy.manage_workspace", "workspace_policy", workspace],
    ["project.manage", "project", project],
    ["gateway_key.manage_organization", "organization_gateway_key", org],
    ["gateway_key.manage_workspace", "workspace_gateway_key", workspace],
    ["credential.resolve", "credential", project],
    ["credential.manage_organization", "credential", org],
    ["credential.manage_workspace", "credential", workspace],
    ["credential.manage", "credential", org],
    ["audit.read_organization", "organization_audit", org],
    ["audit.read_workspace", "workspace_audit", workspace],
    ["principal.manage", "principal", org],
  ] as const;

  it.each(cases)(
    "requires an explicit application grant for %s",
    (action, resourceType, tenant) => {
      const context = application(tenant, [action]);
      allow(context, action, tenant, resourceType, action.endsWith("_own") ? "app-a" : undefined);
      deny(() =>
        allow(
          application(tenant, []),
          action,
          tenant,
          resourceType,
          action.endsWith("_own") ? "app-a" : undefined,
        ),
      );
    },
  );
});

describe("AuthorizationService — human role matrix", () => {
  const matrix = [
    ["inference.execute", "inference", project, ["org_admin", "workspace_admin", "member"]],
    ["execution.read_own", "execution", project, ["org_admin", "workspace_admin", "member"]],
    ["usage.read_own", "usage", project, ["org_admin", "workspace_admin", "member"]],
    ["usage.read_organization", "usage", org, ["org_admin"]],
    ["usage.read_workspace", "usage", workspace, ["org_admin", "workspace_admin"]],
    ["policy.manage_organization", "organization_policy", org, ["org_admin"]],
    ["policy.manage_workspace", "workspace_policy", workspace, ["org_admin", "workspace_admin"]],
    ["project.manage", "project", project, ["org_admin", "workspace_admin"]],
    ["gateway_key.manage_organization", "organization_gateway_key", org, ["org_admin"]],
    [
      "gateway_key.manage_workspace",
      "workspace_gateway_key",
      workspace,
      ["org_admin", "workspace_admin"],
    ],
    ["credential.resolve", "credential", project, []],
    ["credential.manage_organization", "credential", org, ["org_admin"]],
    ["credential.manage_workspace", "credential", workspace, ["org_admin", "workspace_admin"]],
    ["credential.manage", "credential", org, []],
    ["audit.read_organization", "organization_audit", org, ["org_admin"]],
    ["audit.read_workspace", "workspace_audit", workspace, ["org_admin", "workspace_admin"]],
    ["principal.manage", "principal", org, ["org_admin"]],
  ] as const;

  it.each(matrix)(
    "matches the ADR human-role matrix for %s",
    (action, resourceType, tenant, allowedRoles) => {
      for (const role of ["org_admin", "workspace_admin", "member"] as const) {
        const principalId = "user-a";
        const grantScope = role === "org_admin" ? org : workspace;
        const context = human(role, grantScope, principalId);
        const owner = action.endsWith("_own") ? principalId : undefined;
        if ((allowedRoles as readonly string[]).includes(role)) {
          allow(context, action, tenant, resourceType, owner);
        } else {
          deny(() => allow(context, action, tenant, resourceType, owner));
        }
      }
    },
  );
});
