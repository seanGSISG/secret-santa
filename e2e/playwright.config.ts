import { defineConfig, devices } from "@playwright/test";
import { settings } from "./settings";

/**
 * The browser journey: one test (`journey.ts`) in Chromium against a deployment. `just journey
 * <url>` runs it by hand; the workflow `journey.yml` runs it against the preview of each pull
 * request. No trace in CI: a trace keeps the request headers, and the run artifacts of a public
 * repository are public.
 */
export default defineConfig({
  testDir: ".",
  testMatch: "journey.ts",
  // The whole journey must finish in under five minutes.
  timeout: 4 * 60_000,
  expect: { timeout: 20_000 },
  retries: 0,
  workers: 1,
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: settings.url,
    // A step that cannot act fails in seconds, not at the end of the whole test.
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    screenshot: "only-on-failure",
    trace: process.env.CI ? "off" : "retain-on-failure",
  },
});
