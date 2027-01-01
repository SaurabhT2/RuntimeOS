import { z } from "zod";

/** Trusted identity established by gateway authentication, never parsed from a request body. */
export interface AuthenticatedExecutionContext {
  principal: {
    principalId: string;
    principalType: "user" | "application";
  };
  tenant: {
    organizationId: string;
    workspaceId?: string;
    projectId?: string;
    applicationId?: string;
    userId?: string;
  };
  requestId: string;
  correlationId?: string;
}

export const authenticatedExecutionContextSchema: z.ZodType<AuthenticatedExecutionContext> =
  z.object({
    principal: z.object({
      principalId: z.string().uuid(),
      principalType: z.enum(["user", "application"]),
    }),
    tenant: z.object({
      organizationId: z.string().min(1),
      workspaceId: z.string().min(1).optional(),
      projectId: z.string().min(1).optional(),
      applicationId: z.string().min(1).optional(),
      userId: z.string().min(1).optional(),
    }),
    requestId: z.string().min(1),
    correlationId: z.string().min(1).optional(),
  });
