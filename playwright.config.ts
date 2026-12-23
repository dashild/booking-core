import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testIgnore: [
    "cross-browser.spec.ts",
    ...(process.env.E2E_DEMO_MODE === "true" ? [] : ["demo-mode.spec.ts"]),
  ],
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  use: {
    ...devices["iPhone 13"],
    defaultBrowserType: "chromium",
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
  },
});
