import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { DEFAULT_GATEWAY_CONFIG, PostgresVersionedConfigStore } from "@ai-gateway/config";

type Command = "list" | "seed-default" | "publish" | "activate" | "rollback";

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2) as [Command, ...string[]];
  if (!["list", "seed-default", "publish", "activate", "rollback"].includes(command)) {
    throw new Error(
      "Usage: runtime-config:admin <list|seed-default|publish|activate|rollback> [version|file] --actor <id> --summary <text>",
    );
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required.");
  const actor = option(args, "--actor");
  const changeSummary = option(args, "--summary");
  if (command !== "list" && (!actor?.trim() || !changeSummary?.trim())) {
    throw new Error("Mutating commands require non-empty --actor and --summary values.");
  }
  const pool = new Pool({ connectionString, max: 1 });
  try {
    const store = new PostgresVersionedConfigStore(
      {
        query: async <Row = Record<string, unknown>>(text: string, values?: readonly unknown[]) => {
          const result = await pool.query(text, values ? [...values] : undefined);
          return { rows: result.rows as Row¶»§q«^