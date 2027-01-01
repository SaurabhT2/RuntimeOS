import { describe, expect, it } from "vitest";
import { authenticatedExecutionContextSchema } from "../src/execution-context.js";

describe("authenticatedExecutionContextSchema", () => {
  const valid = {
    principal: {
      principalId: "11111111-1111-4111-8111-111111111111",
      principalType: "application",
    },
    tenant: {
      organizationId: "org_1",
      workspaceId: "ws_1",
      projectId: "prj_1",
      applicationId: "app_1",
    },
    requestId: "req_1",
  };

  it("accepts trusted authenticated principal and tenant context", () => {
    expect(authenticatedExecutionContextSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects malformed principal IDs and missing request correlation", () => {
    expect(
      authenticatedExecutionContextSchema.safeParse({
        ...valid,
        principal: { ...valid.principal, principalId: "caller-chosen" },
      }).success,
    ).toBe(false);
    expect(authenticatedExecutionContextSchema.safeParse({ ...valid, requestId: "" }).success).toBe(
      false,
    );
  });
});
