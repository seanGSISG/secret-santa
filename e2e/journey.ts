import { type Browser, expect, type Page, test } from "@playwright/test";
import { expectAccessible } from "./axe";
import { openInbox } from "./inbox";
import { settings } from "./settings";

/** One run: its own exchange and its own addresses, so that two runs never meet. */
const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const inbox = openInbox(settings.databaseUrl);

type Person = { name: string; email: string; page: Page };

/**
 * A person with a browser of their own (a new context: own cookies, own session). With the
 * bypass secret, the first request asks Vercel for its bypass cookie, so the pages need no
 * extra header. That request follows no redirect, so the secret never goes to another site.
 */
async function newPerson(browser: Browser, name: string): Promise<Person> {
  const context = await browser.newContext({ baseURL: settings.url });
  if (settings.bypassSecret !== "") {
    // Vercel answers with its cookie and a redirect to the same path; the redirect is followed
    // without the header, by the request after it.
    await context.request.get("/", {
      maxRedirects: 0,
      headers: {
        "x-vercel-protection-bypass": settings.bypassSecret,
        "x-vercel-set-bypass-cookie": "true",
      },
    });
    const response = await context.request.get("/", { maxRedirects: 0 });
    expect(response.ok(), "The bypass cookie opens the deployment").toBe(true);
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
  await expect(page.getByLabel("Email")).toBeVisible();
  await expectAccessible(page, "Sign in");
  await page.getByLabel("Email").fill(person.email);
  await page.getByRole("button", { name: "Send sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await expectAccessible(page, "Check your inbox");
  await page.goto(await inbox.link(person.email, "Sign in to Secret Santa"));
}

/** Fills the first profile: the name and one hint. */
async function createProfile(person: Person): Promise<void> {
  const { page } = person;
  await expect(page.getByRole("heading", { name: "Set up your profile" })).toBeVisible();
  await expectAccessible(page, "Set up your profile");
  await page.getByLabel("Your name").fill(person.name);
  await page.getByPlaceholder("Coffee, strong and black").fill("Tea");
  await page.getByRole("button", { name: "Save and join" }).click();
}

/**
 * Opens the box on Today with the full suspense: three shakes, then a hold longer than the
 * 1.4 s of the reveal. With `reducedMotion`, the person asks for less motion: one tap opens the
 * box and no animation runs. Returns the person in the box, who must be another one of
 * `everybody`.
 */
async function openTheBox(
  person: Person,
  everybody: Person[],
  reducedMotion = false,
): Promise<Person> {
  const { page } = person;
  await page.emulateMedia({ reducedMotion: reducedMotion ? "reduce" : "no-preference" });
  await page.goto("/");
  const reveal = page.getByRole("region", { name: "Match reveal" });
  const primary = reveal.locator(".rv-actions").getByRole("button").first();
  if (reducedMotion) {
    await expect(primary).toHaveText("Open the box");
    await primary.click();
    await expect(reveal).toHaveAttribute("data-step", "open");
    // The transitions of the open step take 0.01 ms, so they end within a frame or two.
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              document.getAnimations().filter((animation) => animation.playState === "running")
                .length,
          ),
        { message: "No animation runs with reduced motion", timeout: 1_000 },
      )
      .toBe(0);
  } else {
    await expect(primary).toHaveText("Shake the box");
    await expectAccessible(page, "Reveal");
    for (const label of ["Shake the box", "Shake again", "Shake again"]) {
      await expect(primary).toHaveText(label);
      await primary.click();
    }
    await expect(reveal).toHaveAttribute("data-step", "cracked");
    await expect(primary).toHaveText("Hold to open");
    await primary.hover();
    await page.mouse.down();
    await expect(reveal).toHaveAttribute("data-step", "open", { timeout: 5_000 });
    await page.mouse.up();
  }
  const name = (await reveal.locator(".rv-who").textContent())?.trim() ?? "";
  const recipient = everybody.find((other) => other.name === name && other !== person);
  if (!recipient) throw new Error(`${person.name} sees "${name}", not another person.`);
  await expect(reveal.getByRole("status")).toHaveText(`You are the Secret Santa for ${name}.`);
  await expectAccessible(page, "Reveal, open");
  await reveal.getByRole("button", { name: "Got it" }).click();
  return recipient;
}

/** Adds one text idea to the wishlist of the person. */
async function addIdea(person: Person, title: string): Promise<void> {
  const { page } = person;
  await page.goto("/wishlist");
  await page.getByRole("button", { name: "Add idea" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add idea" });
  await expect(dialog).toBeVisible();
  await expectAccessible(page, "Add idea");
  await dialog.getByRole("radiogroup", { name: "Idea type" }).getByText("Text").click();
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByRole("button", { name: "Add idea" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(title)).toBeVisible();
}

test("the critical path, from the first sign-in to the mark of a bought gift", async ({
  browser,
}) => {
  const organizer = await newPerson(browser, "Olive");
  const avery = await newPerson(browser, "Avery");
  const blake = await newPerson(browser, "Blake");
  const people = [avery, blake];
  const everybody = [organizer, avery, blake];
  const exchangeName = `Journey ${run}`;
  const ideaOf = (person: Person) => `A gift for ${person.name}`;

  await test.step("the organizer signs in and sets up a profile", async () => {
    await signIn(organizer);
    await createProfile(organizer);
    await expect(organizer.page.getByRole("heading", { name: "Today" })).toBeVisible();
    await expectAccessible(organizer.page, "Today, no exchange");
  });

  await test.step("the organizer creates the exchange and invites two people", async () => {
    const { page } = organizer;
    await page.goto("/organize");
    await expect(page.getByLabel("Exchange name")).toBeVisible();
    await expectAccessible(page, "Create exchange");
    await page.getByLabel("Exchange name").fill(exchangeName);
    await page.getByRole("button", { name: "Create exchange" }).click();
    await expect(page.getByLabel("Email addresses")).toBeVisible();
    await expectAccessible(page, "Organize, people");
    await page.getByLabel("Email addresses").fill(people.map((person) => person.email).join(" "));
    await page.getByRole("button", { name: /^Send/ }).click();
    await expect(page.getByText("2 invites sent")).toBeVisible();
    for (const step of ["rules", "exclusions"]) {
      await page.goto(`/organize?step=${step}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectAccessible(page, `Organize, ${step}`);
    }
  });

  await test.step("both people accept the invite from their mail", async () => {
    for (const person of people) {
      await signIn(person, await inbox.link(person.email, `You are invited to ${exchangeName}`));
      await createProfile(person);
      await expect(person.page.getByRole("heading", { name: "Today" })).toBeVisible();
    }
    await expectAccessible(blake.page, "Today, before the draw");
  });

  await test.step("everybody adds an idea", async () => {
    for (const person of everybody) await addIdea(person, ideaOf(person));
  });

  await test.step("the organizer draws", async () => {
    const { page } = organizer;
    await page.goto("/organize?step=draw");
    await expect(page.getByRole("button", { name: "Draw names" })).toBeVisible();
    await expectAccessible(page, "Organize, draw");
    await page.getByRole("button", { name: "Draw names" }).click();
    await expect(page.getByRole("button", { name: "View all assignments" })).toBeVisible();
    await expectAccessible(page, "Organize, drawn");
  });

  // Avery is the Santa of the last two steps; the draw decides whom Avery buys for.
  const santa = avery;
  const recipient = await test.step("each person opens the box", async () => {
    await openTheBox(organizer, everybody);
    await openTheBox(blake, everybody, true);
    const recipient = await openTheBox(santa, everybody);
    await expect(santa.page.getByRole("region", { name: "Your person" })).toBeVisible();
    await expectAccessible(santa.page, "Today, after the reveal");
    return recipient;
  });

  await test.step("a Santa marks the gift as bought", async () => {
    const { page } = santa;
    await page.goto("/ideas");
    const ideas = page.getByLabel(`Ideas for ${recipient.name}`);
    await expect(ideas.getByText(ideaOf(recipient))).toBeVisible();
    await expectAccessible(page, "Gift ideas");
    await ideas.getByRole("button", { name: "Mark as bought" }).click();
    await expect(
      ideas.getByRole("button", { name: `Unmark ${ideaOf(recipient)} as bought` }),
    ).toBeVisible();
  });

  await test.step("the person sees the mark, not the name of the Santa", async () => {
    const { page } = recipient;
    await page.goto("/wishlist");
    await expect(page.getByText("1 of 1 bought")).toBeVisible();
    await expect(page.getByText(santa.name)).toHaveCount(0);
    await expectAccessible(page, "Wishlist");
    await page.goto("/profile");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectAccessible(page, "Profile");
    await page.goto("/no-such-page");
    await expect(page.getByRole("heading", { name: "Page not found", level: 1 })).toBeVisible();
    await expectAccessible(page, "Not found");
  });

  await test.step("the Santa writes in Elf Mail; the person reads it from their mail, with no name", async () => {
    const note = `What size do you wear? ${run}`;
    await santa.page.goto("/mail?thread=person");
    await santa.page.getByLabel(`Write to ${recipient.name}`).fill(note);
    await santa.page.getByRole("button", { name: "Send" }).click();
    const { page } = recipient;
    await page.goto(await inbox.link(recipient.email, "Your Secret Santa sent you a note"));
    await expect(
      page.getByRole("region", { name: "Your Secret Santa" }).getByText(note),
    ).toBeVisible();
    await expect(page.getByText(santa.name)).toHaveCount(0);
  });
});
