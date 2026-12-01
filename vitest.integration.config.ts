import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    env: {
      RUN_INTEGRATION_TESTS: "true",
    },
  },
});
