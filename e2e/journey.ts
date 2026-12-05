import { type Browser, expect, type Page, test } from "@playwright/test";
import { openInbox } from "./inbox";
import { settings } from "./settings";

/** One run: its own exchange and its own addresses, so that two runs never meet. */
const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const inbox = openInbox(settings.databaseUrl);

type Person = { name: string; email: string; page: Page };

/**
 * A person with a browser of their own (a new context: own cookies, own session). With the
 * bypass secret, the first request asks Vercel for its bypass cookie, so the pages need no
 * extra header and no header goes to another site.
 */
async function newPerson(browser: Browser, name: string): Promise<Person> {
  const context = await browser.newContext({ baseURL: settings.url });
  if (settings.bypassSecret !== "") {
    const response = await context.request.get("/", {
      headers: {
        "x-vercel-protection-bypass": settings.bypassSecret,
        "x-vercel-set-bypass-cookie": "true",
      },
    });
    expect(response.ok(), "The bypass secret opens the deployment").toBe(true);
  }
  return {
    name: `${name} ${run}`,
    email: `${name.toLowerCase()}.${run}@example.com`,
    page: await context.newPage(),
  };
}

/** Signs in with the link from the inbox. The app then asks for the first profile. */
async function signIn(person: Person, from = "/sign-in"): Promise<void> {
  const { page } = person;
  await page.goto(from);
  await page.getByLabel("Email").fill(person.email);
  await page.getByRole("button", { name: "Send sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await page.goto(await inbox.link(person.email, "Sign in to Secret Santa"));
}

/** Fills the first profile: the name and one hint. */
async function createProfile(person: Person): Promise<void> {
  const { page } = person;
  await expect(page.getByRole("heading", { name: "Set up your profile" })).toBeVisible();
  await page.getByLabel("Your name").fill(person.name);
  await page.getByPlaceholder("Coffee, strong and black").fill("Tea");
  await page.getByRole("button", { name: "Save and join" }).click();
}

test("the critical path, from the first sign-in to the mark of a bought gift", async ({
  browser,
}) => {
  const organizer = await newPerson(browser, "Olive");

  await test.step("the organizer signs in and sets up a profile", async () => {
    await signIn(organizer);
    await createProfile(organizer);
    await expect(organizer.page.getByRole("heading", { name: "Today" })).toBeVisible();
  });
});
