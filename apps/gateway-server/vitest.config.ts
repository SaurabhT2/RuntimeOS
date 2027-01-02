import { defineConfig, mergeConfig } from "vitest/config";
import { sharedTestConfig } from "../../vitest.config.base.js";

export default mergeConfig(
  defineConfig({ test: sharedTestConfig }),
  defineConfig({
    test: {
      include: ["test/**/*.test.ts"],
      coverage: {
        include: ["src/**/*.ts"],
        // `index.ts` is the process entrypoint (`listen()` + signal
        // handlers on the real process) — exercised by nothing short of an
        // actual process spawn. The composition/routing logic itself lives
        // in `@ai-gateway/gateway-runtime` (shared with `apps/vercel-adapter`)
        // since the EM-5.5 extraction; this app's own `http/server.ts` is
        // covered by the integration suite. See this package's README,
        // Testing strategy.
        exclude: [
          "src/index.ts",
          "src/migrate-model-registry.ts",
          "src/migrate-credentials.ts",
          "src/migrate-identities.ts",
          "src/manage-identity.ts",
          // Operator-only process entrypoints; the underlying store and migration
          // behavior is exercised by the PostgreSQL-backed CI integration tests.
          "src/manage-runtime-config.ts",
          "src/migrate-runtime-config.ts",
          "src/migrate-budget-ledger.ts",
          "src/migrate-agent-runs.ts",
        ],
      },
    },
  }),
);
