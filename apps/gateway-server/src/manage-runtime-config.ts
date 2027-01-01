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
          return { rows: result.rows as Row[], rowCount: result.rowCount };
        },
      },
      process.env.GATEWAY_CONFIG_KEY ?? "gateway",
    );
    if (command === "list") {
      console.info(
        JSON.stringify(
          {
            currentVersion: await store.currentVersion(),
            versions: await store.listVersions(),
            events: await store.listEvents(),
          },
          null,
          2,
        ),
      );
      return;
    }
    if (command === "seed-default") {
      const version = await store.createVersion({
        payload: DEFAULT_GATEWAY_CONFIG,
        actor: actor!,
        changeSummary: changeSummary!,
      });
      await store.activate(version, {
        actor: actor!,
        changeSummary: `Initial activation: ${changeSummary}`,
      });
      console.info(`Created and activated initial GatewayConfig version ${version}.`);
      return;
    }
    if (command === "publish") {
      const file = args.find(
        (arg) => !arg.startsWith("--") && arg !== actor && arg !== changeSummary,
      );
      if (!file) throw new Error("publish requires a JSON file path.");
      const payload = JSON.parse(await readFile(file, "utf8")) as unknown;
      const version = await store.createVersion({
        payload,
        actor: actor!,
        changeSummary: changeSummary!,
      });
      console.info(`Validated candidate configuration version ${version}; it is not active.`);
      return;
    }
    const version = args.find((arg) => !arg.startsWith("--"));
    if (!version) throw new Error(`${command} requires a version number.`);
    if (command === "activate") {
      await store.activate(version, { actor: actor!, changeSummary: changeSummary! });
      console.info(`Activated configuration version ${version}.`);
    } else {
      await store.rollback(version, { actor: actor!, changeSummary: changeSummary! });
      console.info(`Rolled back configuration to version ${version}.`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error("[gateway-server] runtime-config operation failed", error);
  process.exitCode = 1;
});
