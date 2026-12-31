import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

// Skip environments without a Git worktree (for example, source archives).
if (!existsSync(".git")) process.exit(0);

const result = spawnSync("git", ["config", "core.hooksPath", ".githooks"], {
  stdio: "inherit",
});

if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
