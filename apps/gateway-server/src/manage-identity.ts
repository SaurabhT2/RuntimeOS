import { Pool } from "pg";
import { PostgresIdentityStore } from "@ai-gateway/middleware";

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
}

function required(args: string[], name: string): string {
  const value = option(args, name)?.trim();
  if (!value) throw new Error(`--${name} is required.`);
  return value;
}

function usage(): never {
  throw new Error(
    [
      "Usage:",
      "  identity:admin create-application --name NAME --organization-id ORG --permission inference.execute [--workspace-id ID] [--project-id ID] [--expires-at ISO]",
      "  identity:admin issue-key --principal-id UUID [--expires-at ISO]",
      "  identity:admin grant-permission --principal-id UUID --organization-id ORG --permission ACTION [--workspace-id ID] [--project-id ID] [--expires-at ISO]",
      "  identity:admin revoke-key --key-id UUID --actor OPERATOR",
      "  identity:admin revoke-grant --grant-id UUID --actor OPERATOR",
      "  identity:admin set-enabled --principal-id UUID --enabled true|false",
    ].join("\n"),
  );
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (!command) usage();
  const databaseUrl = process.env.DATABASE_URL;
  const pepper = process.env.GATEWAY_IDENTITY_PEPPER;
  if (!databaseUrl) throw new Error("DATABASE_URL is required.");
  if (!pepper || Buffer.byteLength(pepper, "utf8") < 32) {
    throw new Error("GATEWAY_IDENTITY_PEPPER must contain at least 32 UTF-8 bytes.");
  }
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const store = new PostgresIdentityStore(
    {
      query: async <Row = Record<string, unknown>>(text: string, values?: readonly unknown[]) => {
        const result = await pool.query(text, values ? [...values] : undefined);
        return { rows: result.rows as Row[], rowCount: result.rowCount };
      },
    },
    pepper,
  );
  const audience = process.env.GATEWAY_IDENTITY_AUDIENCE ?? "runtimeos.gateway";
  try {
    if (command === "create-application") {
      const principalId = await store.createPrincipal({
        principalType: "application",
        displayName: required(args, "name"),
      });
      try {
        const grantId = await store.grant({
          principalId,
          organizationId: required(args, "organization-id"),
          workspaceId: option(args, "workspace-id"),
          projectId: option(args, "project-id"),
          permission: required(args, "permission"),
          expiresAt: option(args, "expires-at"),
        });
        const key = await store.issueKey({
          principalId,
          audience,
          expiresAt: option(args, "expires-at"),
        });
        // The raw key is intentionally emitted once, only at provisioning time.
        process.stdout.write(
          `${JSON.stringify({ principalId, grantId, keyId: key.keyId, apiKey: key.apiKey, audience }, null, 2)}\n`,
        );
      } catch (error) {
        await store.setPrincipalEnabled(principalId, false);
        throw error;
      }
      return;
    }
    if (command === "issue-key") {
      const key = await store.issueKey({
        principalId: required(args, "principal-id"),
        audience,
        expiresAt: option(args, "expires-at"),
      });
      process.stdout.write(
        `${JSON.stringify({ keyId: key.keyId, apiKey: key.apiKey, audience }, null, 2)}\n`,
      );
      return;
    }
    if (command === "grant-permission") {
      const grantId = await store.grant({
        principalId: required(args, "principal-id"),
        organizationId: required(args, "organization-id"),
        workspaceId: option(args, "workspace-id"),
        projectId: option(args, "project-id"),
        permission: required(args, "permission"),
        expiresAt: option(args, "expires-at"),
      });
      process.stdout.write(`${JSON.stringify({ grantId })}\n`);
      return;
    }
    if (command === "revoke-key") {
      const revoked = await store.revokeKey(required(args, "key-id"), required(args, "actor"));
      process.stdout.write(`${JSON.stringify({ revoked })}\n`);
      return;
    }
    if (command === "revoke-grant") {
      const revoked = await store.revokeGrant(required(args, "grant-id"), required(args, "actor"));
      process.stdout.write(`${JSON.stringify({ revoked })}\n`);
      return;
    }
    if (command === "set-enabled") {
      const enabled = required(args, "enabled");
      if (enabled !== "true" && enabled !== "false") {
        throw new Error("--enabled must be true or false.");
      }
      const updated = await store.setPrincipalEnabled(
        required(args, "principal-id"),
        enabled === "true",
      );
      process.stdout.write(`${JSON.stringify({ updated, enabled: enabled === "true" })}\n`);
      return;
    }
    usage();
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    `[gateway-server] identity administration failed: ${error instanceof Error ? error.message : "unknown error"}`,
  );
  process.exitCode = 1;
});
