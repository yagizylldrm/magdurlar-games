import { defineConfig, devices } from "@playwright/test";

// Runs against a live stack. `bun run test:e2e` starts an isolated compose stack and sets E2E_BASE_URL.
export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:18081",
    locale: "tr-TR",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  // Chromium by default; `E2E_BROWSERS=chromium,firefox,webkit` adds the others (cross-browser check, docs/reviews/ui6.md).
  projects: (process.env.E2E_BROWSERS ?? "chromium").split(",").map((name) => ({
    name,
    use: {
      ...devices[name === "firefox" ? "Desktop Firefox" : name === "webkit" ? "Desktop Safari" : "Desktop Chrome"],
    },
  })),
});
