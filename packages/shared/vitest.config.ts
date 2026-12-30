import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    // Cap local workers so a run does not saturate every core; CI keeps the default
    maxWorkers: process.env.CI ? undefined : 2,
    include: ["src/**/*.test.ts"],
  },
});
