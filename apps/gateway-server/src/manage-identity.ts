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
    th¶»§q«^