import type { IncomingMessage, ServerResponse } from "node:http";
import type { BudgetUsageQuery, DurableBudgetLedger } from "@ai-gateway/budget-governance";
import type { GatewayApp } from "../../bootstrap.js";
import type { BudgetTenantRef } from "@ai-gateway/budget-governance";
import { GatewayError } from "@ai-gateway/core-contracts";
import { extractApiKey } from "../auth-header.js";
import { sendError, sendJson } from "../respond.js";

function durableLedger(app: GatewayApp): DurableBudgetLedger {
  const ledger = app.budgetLedger;
  if (
    !ledger ||
    !("durability" in ledger) ||
    ledger.durability !== "durable" ||
    typeof (ledger as DurableBudgetLedger).listUsage !== "function" ||
    typeof (ledger as DurableBudgetLedger).getUsageSummary !== "function"
  ) {
    throw new GatewayError(
      "SERVICE_UNAVAILABLE",
      "Durable usage reporting is not configured.",
      true,
    );
  }
  return ledger as DurableBudgetLedger;
}

function optional(params: URLSearchParams, key: string): string | undefined {
  const value = params.get(key)?.trim();
  return value ? value : undefined;
}

function parseInteger(value: string | undefined, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value))
    throw new GatewayError("INVALID_TASK", "Invalid pagination parameter.", false);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > max) {
    throw new GatewayError("INVALID_TASK", "Pagination parameter is out of range.", false);
  }
  return parsed;
}

async function usageQuery(
  req: IncomingMessage,
  app: GatewayApp,
): Promise<{
  ledger: DurableBudgetLedger;
  query: BudgetUsageQuery;
}> {
  const url = new URL(req.url ?? "/v1/usage", "http://runtimeos.local");
  const organizationId = optional(url.searchParams, "organizationId");
  if (!organizationId) {
    throw new GatewayError("INVALID_TASK", "organizationId is required.", false);
  }
  const tenant: BudgetTenantRef = {
    organizationId,
    ...(optional(url.searchParams, "workspaceId")
      ? { workspaceId: optional(url.searchParams, "workspaceId") }
      : {}),
    ...(optional(url.searchParams, "projectId")
      ? { projectId: optional(url.searchParams, "projectId") }
      : {}),
    ...(optional(url.searchParams, "userId")
      ? { userId: optional(url.searchParams, "userId") }
      : {}),
  };
  const auth = await app.auth.authenticateAsync(extractApiKey(req), tenant);
  const action =
    auth.principalType === "application" || tenant.userId
      ? "usage.read_own"
      : tenant.workspaceId
        ? "usage.read_workspace"
        : "usage.read_organization";
  if (tenant.userId && tenant.userId !== auth.tenant.userId) {
    throw new GatewayError(
      "FORBIDDEN",
      "Usage scope is outside the authenticated principal.",
      false,
    );
  }
  const applicationId = optional(url.searchParams, "applicationId");
  if (auth.principalType === "application" && applicationId && applicationId !== auth.principalId) {
    throw new GatewayError(
      "FORBIDDEN",
      "Application principals may only read their own usage.",
      false,
    );
  }
  app.auth.authorizeResource(auth, {
    action,
    resourceType: "usage",
    tenant,
    ...(tenant.userId || auth.principalType === "application"
      ? { ownerPrincipalId: auth.principalId }
      : {}),
  });
  const from = optional(url.searchParams, "from");
  const to = optional(url.searchParams, "to");
  for (const date of [from, to]) {
    if (date && Number.isNaN(Date.parse(date))) {
      throw new GatewayError("INVALID_TASK", "from and to must be valid timestamps.", false);
    }
  }
  if (from && to && Date.parse(from) >= Date.parse(to)) {
    throw new GatewayError("INVALID_TASK", "from must be earlier than to.", false);
  }
  const limit = parseInteger(optional(url.searchParams, "limit"), 100, 500);
  const offset = parseInteger(optional(url.searchParams, "offset"), 0, 1_000_000);
  return {
    ledger: durableLedger(app),
    query: {
      tenant,
      applicationId: auth.principalType === "application" ? auth.principalId : applicationId,
      providerId: optional(url.searchParams, "providerId"),
      modelId: optional(url.searchParams, "modelId"),
      from,
      to,
      limit,
      offset,
    },
  };
}

export async function handleUsage(
  req: IncomingMessage,
  res: ServerResponse,
  app: GatewayApp,
): Promise<void> {
  try {
    const { ledger, query } = await usageQuery(req, app);
    const page = await ledger.listUsage(query);
    sendJson(res, 200, {
      items: page.items,
      page: { limit: query.limit, offset: query.offset, total: page.total },
    });
  } catch (error) {
    sendError(res, error);
  }
}

export async function handleUsageSummary(
  req: IncomingMessage,
  res: ServerResponse,
  app: GatewayApp,
): Promise<void> {
  try {
    const { ledger, query } = await usageQuery(req, app);
    const { limit: _limit, offset: _offset, ...summaryQuery } = query;
    const summary = await ledger.getUsageSummary(summaryQuery);
    sendJson(res, 200, summary);
  } catch (error) {
    sendError(res, error);
  }
}
