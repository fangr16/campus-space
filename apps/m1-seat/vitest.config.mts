import { defineConfig, mergeConfig } from "vitest/config";
import { sharedVitestConfig } from "../../vitest.shared.mjs";

export default mergeConfig(
  sharedVitestConfig({ swc: true }),
  defineConfig({
    test: {
      // The reminder scan's timer stays off; tests call scan() with their own clock.
      env: { M1_REMINDER_SCAN_INTERVAL_MS: "0" },
      coverage: {
        // Controllers, repositories and the Prisma service are thin adapters. They are covered
        // by the *.int-spec.ts suite against a real database (pnpm test:integration), which is
        // the evidence ADR-0005 asks for; the unit gate measures services and pure logic.
        // screen-link.ts is a command-line wrapper like seed.ts: argument parsing and one upsert.
        exclude: [
          "src/**/*.controller.ts",
          "src/**/*.repository.ts",
          "src/prisma/**",
          "src/screen-link.ts",
        ],
      },
    },
  }),
);
