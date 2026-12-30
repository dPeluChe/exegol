import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    setupFiles: ["./test/setup.ts"],
    // Tests that run real git (worktrees, snapshots) take over 5 s on the Windows runner
    testTimeout: process.platform === "win32" ? 30_000 : 5_000,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
    // Cap local workers so a run does not saturate every core; CI keeps the default
    maxWorkers: process.env.CI ? undefined : 3,
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    // A test that reaches the real trs records the call in this folder, not the developer's ~/.trs
    env: { TRS_HOME: path.join(tmpdir(), "exegol-test-trs") },
    coverage: {
      provider: "v8",
      include: [
        "src/main/agents/scoring.ts",
        "src/main/agents/spawn-env.ts",
        "src/main/agents/status-parser.ts",
        "src/main/terminal/ring-buffer.ts",
        "src/main/pipeline/context.ts",
      ],
      reportsDirectory: "../../coverage",
    },
    alias: {
      "@exegol/shared": path.resolve(__dirname, "../../packages/shared/src"),
      libsql: path.resolve(__dirname, "test/libsql.ts"),
    },
  },
  resolve: {
    alias: {
      "@main/*": path.resolve(__dirname, "src/main/*"),
    },
  },
});
