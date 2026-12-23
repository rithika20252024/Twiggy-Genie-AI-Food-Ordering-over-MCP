import { defineConfig } from "vitest/config";

/**
 * Integration test config — runs ONLY *.integration.test.ts files.
 * These tests hit a real Neon database via DATABASE_URL_UNPOOLED,
 * loaded from the repo root .env.local by the test:integration script.
 */
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["src/__tests__/*.integration.test.ts"],
    // Integration tests create isolated users; a higher timeout covers
    // Neon scale-to-zero cold starts.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    coverage: {
      provider: "v8",
      reporter: ["text"],
    },
  },
});
