import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { settings } from "./settings";

/**
 * The browser journey: one test (`journey.ts`) in Chromium against the app on this computer, and
 * a short check of the German app (`german.ts`).
 * Playwright starts the API in production mode, which serves the build of the web app (run
 * `just build` first; `just journey` does), waits for its health route, and stops it at the end.
 * The API migrates `JOURNEY_DATABASE_URL` on start and keeps its mail in the `outbox` table
 * there, where the journey reads the links. The CI runs `just journey` on a PostgreSQL service.
 */
export default defineConfig({
  testDir: ".",
  // The journey in English, and a short run of the app in German.
  testMatch: ["journey.ts", "german.ts"],
  // The whole journey must finish in under five minutes.
  timeout: 4 * 60_000,
  expect: { timeout: 20_000 },
  retries: 0,
  workers: 1,
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: settings.url,
    // The pages of the built-in fixtures speak English. Without a locale, Chromium takes the
    // language of the machine. The contexts that a test makes itself set their own.
    locale: "en-US",
    // A step that cannot act fails in seconds, not at the end of the whole test.
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    screenshot: "only-on-failure",
    // The trace holds only the throwaway sessions and links of this run.
    trace: "retain-on-failure",
  },
  webServer: {
    command: "bun run --cwd ../api start",
    url: `${settings.url}/api/health`,
    // Never a server that runs already: its settings could be other ones.
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: "pipe",
    // Added to the environment of the shell. The outbox transport is allowed in production
    // only because APP_URL is a loopback origin (see `readEnv`).
    env: {
      NODE_ENV: "production",
      PORT: new URL(settings.url).port,
      APP_URL: settings.url,
      // A new secret for each run.
      BETTER_AUTH_SECRET: randomBytes(32).toString("base64"),
      MAIL_TRANSPORT: "outbox",
      CLIENT_IP_HEADER: "",
      // An open site: the people of the journey create their own exchange.
      ORGANIZER_EMAILS: "",
      DB_DRIVER: "postgres",
      DATABASE_URL: settings.databaseUrl,
    },
  },
});
