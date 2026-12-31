import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { extname, resolve } from "node:path";

const prettierCli = resolve("node_modules/prettier/bin/prettier.cjs");
if (!existsSync(prettierCli)) {
  console.error("Prettier is not installed. Run `pnpm install` and retry.");
  process.exit(1);
}

const prettierExtensions = new Set([
  ".astro",
  ".cjs",
  ".css",
  ".graphql",
  ".gql",
  ".html",
  ".js",
  ".jsx",
  ".json",
  ".jsonc",
  ".md",
  ".mdx",
  ".mjs",
  ".scss",
  ".less",
  ".svelte",
  ".ts",
  ".tsx",
  ".yaml",
  ".yml",
  ".vue",
]);

const staged = execFileSync(
  "git",
  ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"],
  { encoding: "utf8" },
)
  .split("\0")
  .filter(Boolean)
  .filter((file) => prettierExtensions.has(extname(file).toLowerCase()));

if (staged.length === 0) process.exit(0);

const format = spawnSync(
  process.execPath,
  [prettierCli, "--write", "--", ...staged],
  { stdio: "inherit" },
);
if (format.error) throw format.error;
if (format.status !== 0) process.exit(format.status ?? 1);

execFileSync("git", ["add", "--", ...staged], { stdio: "inherit" });
