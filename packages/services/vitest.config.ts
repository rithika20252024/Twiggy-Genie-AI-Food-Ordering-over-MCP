import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["src/__tests__/**/*.test.ts"],
    // Integration tests (*.integration.test.ts) require a real Neon database
    // connection and are run separately via `pnpm test:integration`
    // (vitest.integration.config.ts). Keep this suite DB-free and fast.
    exclude: ["src/__tests__/*.integration.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
    },
  },
});
