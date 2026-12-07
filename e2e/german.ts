import { expect, test } from "@playwright/test";
import { openInbox } from "./inbox";
import { settings } from "./settings";

/**
 * A browser that speaks German gets the German app: the app picks the language from the browser
 * when it starts, names it on the page, and sends it to the API, whose sign-in mail is German.
 * The journey itself (`journey.ts`) runs in English.
 */
const inbox = openInbox(settings.databaseUrl);
test.afterAll(() => inbox.close());

test("a German browser gets the German app, and the API answers in German", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: settings.url, locale: "de-DE" });
  const page = await context.newPage();
  const email = `greta.${Date.now().toString(36)}@example.com`;

  await page.goto("/sign-in");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");

  // A call of the app itself names the language of the app. (The first `/api/me` is the
  // preload of index.html, which the browser sends with its own `de-DE`.)
  const linkRequest = page.waitForRequest((request) => request.url().endsWith("/api/auth/link"));
  await page.getByLabel("E-Mail").fill(email);
  await page.getByRole("button", { name: "Anmeldelink senden" }).click();
  expect((await linkRequest).headers()["accept-language"]).toBe("de");
  await expect(page.getByRole("heading", { name: "Schau in dein Postfach" })).toBeVisible();

  // The API wrote the sign-in mail in the language that the app sent.
  await page.goto(await inbox.link(email, "Bei Secret Santa anmelden"));
  await expect(page.getByRole("heading", { name: "Richte dein Profil ein" })).toBeVisible();

  await context.close();
});
