import { defineConfig, devices } from "@playwright/test";

// Browser acceptance for the release runbook. Run with: npm run e2e
// (requires `npx playwright install` once). Not part of `npm run check`.
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  fullyParallel: true,
  // In CI: fail on a stray test.only, retry once (a trace is kept for the retry), and write an HTML report.
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Optional: reuse an already-installed Chromium instead of downloading one.
        launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : undefined,
      },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "npm run start",
        url: "http://localhost:3000",
        timeout: 120_000,
        // CI always starts a fresh server on the build it just made; locally an
        // already-running `npm run start` is reused (restart it after rebuilding).
        reuseExistingServer: !process.env.CI,
      },
});
