import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      include: ["src/**/*.ts"],
      provider: "v8",
    },
    projects: [
      {
        test: {
          include: ["test/unit/**/*.spec.ts"],
          name: "unit",
        },
      },
      ...["integration", "e2e"].map((name) => ({
        test: {
          globalSetup: ["test/support/postgres.ts"],
          hookTimeout: 30_000,
          include: [`test/${name}/**/*.spec.ts`],
          name,
          testTimeout: 20_000,
        },
      })),
    ],
  },
});
