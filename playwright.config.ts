import { defineConfig, devices } from "@playwright/test";
import { assertSafeQaTargetUrl } from "./e2e/fixtures/envGuard";

const DEFAULT_PORT = process.env.PORT || "3000";
const baseURL = process.env.PLAYWRIGHT_BASE_URL || ["http:", "", `localhost:${DEFAULT_PORT}`].join("/");
const browserChannel = process.env.PW_BROWSER_CHANNEL || "chrome";

// Fail closed before launching any browser if PLAYWRIGHT_BASE_URL points to production or an unapproved host.
assertSafeQaTargetUrl(baseURL);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  outputDir: "qa-artifacts/test-results",
  reporter: [
    ["list"],
    ["html", { outputFolder: "qa-artifacts/playwright-report", open: "never" }],
    ["json", { outputFile: "qa-artifacts/results.json" }],
  ],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    ...(browserChannel !== "chromium" ? { channel: browserChannel } : {}),
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        ...(browserChannel !== "chromium" ? { channel: browserChannel } : {}),
      },
    },
    {
      name: "tablet",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 768, height: 1024 },
        hasTouch: true,
        ...(browserChannel !== "chromium" ? { channel: browserChannel } : {}),
      },
    },
    {
      name: "mobile",
      use: {
        ...devices["Pixel 7"],
        viewport: { width: 390, height: 844 },
        ...(browserChannel !== "chromium" ? { channel: browserChannel } : {}),
      },
    },
  ],
});
