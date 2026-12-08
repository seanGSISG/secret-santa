import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { expectAccessible, PHONE } from "./axe";
import { openInbox } from "./inbox";
import { settings } from "./settings";

/** One run: its own exchange and its own addresses, so that two runs never meet. */
const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const inbox = openInbox(settings.databaseUrl);

type Person = { name: string; email: string; page: Page };

test.afterAll(() => inbox.close());

/**
 * A person with a browser of their own (a new context: own cookies, own session). A context of
 * `browser.newContext` takes no option of the config, so it gets the English locale here: the
 * journey reads the English texts, whatever the machine speaks.
 */
async function newPerson(browser: Browser, name: string): Promise<Person> {
  const context = await browser.newContext({ baseURL: settings.url, locale: "en-US" });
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

/** The name that the organizer gives the first invited person before they join. */
const GIVEN_NAME = "Auntie";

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

test("the critical path, from the first sign-in to The Reveal", async ({ browser }) => {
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
    // A party far ahead: the exchange ends on its own 24 hours after the party, and the
    // journey ends it by hand at its last step.
    await page.getByLabel("Party date").fill("2099-12-24");
    await page.getByRole("button", { name: "Create exchange" }).click();
    await expect(page.getByLabel("Email addresses")).toBeVisible();
    await expectAccessible(page, "Organize, people");
    await page.getByLabel("Email addresses").fill(people.map((person) => person.email).join(" "));
    await page.getByRole("button", { name: /^Send/ }).click();
    await expect(page.getByText("2 invites sent")).toBeVisible();
    // The first person gets a name for the draw before they join.
    const [first] = people;
    if (!first) throw new Error("The journey invites nobody.");
    await page.getByRole("button", { name: `Edit ${first.email}` }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("Display name").fill(GIVEN_NAME);
    await expectAccessible(page, "Organize, invited person");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: `Edit ${GIVEN_NAME}` })).toBeVisible();
    await page.goto("/organize?step=rules");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectAccessible(page, "Organize, rules");
    // A one-way rule: the organizer had the first person last year. The draw of three people
    // stays possible with it.
    await page.goto("/organize?step=exclude");
    await page.getByLabel("Santa").selectOption({ label: organizer.name });
    await page.getByLabel("Person").selectOption({ label: GIVEN_NAME });
    await page.getByRole("button", { name: "Add rule" }).click();
    await expect(
      page.getByRole("listitem", { name: `${organizer.name} can't draw ${GIVEN_NAME}` }),
    ).toBeVisible();
    await expectAccessible(page, "Organize, exclude");
  });

  await test.step("both people accept the invite from their mail", async () => {
    for (const person of people) {
      await signIn(person, await inbox.link(person.email, `You are invited to ${exchangeName}`));
      // The first profile starts with the name that the organizer gave the person.
      await expect(person.page.getByLabel("Your name")).toHaveValue(
        person === people[0] ? GIVEN_NAME : "",
      );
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
    // Organize opens on the dashboard, which leads to the Draw step.
    await page.goto("/organize");
    await expect(page.getByRole("button", { name: "Open the draw" })).toBeVisible();
    await expectAccessible(page, "Organize, dashboard");
    await page.getByRole("button", { name: "Open the draw" }).click();
    await expect(page.getByRole("button", { name: "Draw names" })).toBeVisible();
    await expectAccessible(page, "Organize, draw");
    // "Draw names" saves nothing: it shows a preview. The organizer keeps one pair, draws the
    // two others again, and uses the draw.
    await page.getByRole("button", { name: "Draw names" }).click();
    await expect(page.getByRole("heading", { name: "Draw 1" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Your Santa · tap to show" })).toBeVisible();
    await expectAccessible(page, "Organize, draw preview");
    await page.getByRole("button", { name: `Keep the Santa of ${blake.name}` }).click();
    await page.getByRole("button", { name: "Draw 2 again" }).click();
    await expect(page.getByRole("heading", { name: "Draw 2" })).toBeVisible();
    await page.getByRole("button", { name: "Use this draw" }).click();
    await expect(page.getByRole("button", { name: "View all assignments" })).toBeVisible();
    await expectAccessible(page, "Organize, drawn");
    await page.goto("/organize");
    await expect(page.getByRole("heading", { name: "Needs a nudge" })).toBeVisible();
    await expect(page.getByRole("button", { name: "View all assignments" })).toBeVisible();
    await expectAccessible(page, "Organize, dashboard after the draw");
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
    // The avatar sheet works on a copy: a choice counts only after "Use this avatar", and the
    // save of the form keeps it. The journey has no avatar storage, so the sheet has the colours.
    // The radio of a chip is hidden under the chip, so the click goes to its place (`force`).
    const sheet = page.getByRole("dialog", { name: "Choose your avatar" });
    const rose = sheet.getByRole("radio", { name: "Rose" });
    await page.getByRole("button", { name: "Change avatar" }).click();
    await expectAccessible(page, "Choose your avatar");
    await rose.check({ force: true });
    await sheet.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Change avatar" }).click();
    await expect(rose).not.toBeChecked();
    await rose.check({ force: true });
    await sheet.getByRole("button", { name: "Use this avatar" }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "Change avatar" }).click();
    await expect(rose).toBeChecked();
    await sheet.getByRole("button", { name: "Close" }).click();
    await page.goto("/no-such-page");
    await expect(page.getByRole("heading", { name: "Page not found", level: 1 })).toBeVisible();
    await expectAccessible(page, "Not found");
  });

  const note = `What size do you wear? ${run}`;
  await test.step("the Santa writes in Elf Mail; the person reads it from their mail, with no name", async () => {
    // A starter writes the note in the language of the person, not of the Santa: a note in the
    // Santa's language could tell the person who their Santa is. The person's profile gets German
    // from their own session (the API keeps the language of `/api/me`), with their page away
    // from the app so that it sends no English `/api/me` meanwhile; English comes back before
    // the note goes out, so the mail below is in English.
    const languageOf = async (language: string) => {
      const response = await recipient.page.request.get("/api/me", {
        headers: { "accept-language": language },
      });
      expect(response.ok()).toBe(true);
    };
    await recipient.page.goto("about:blank");
    await languageOf("de");
    await santa.page.goto("/mail?thread=person");
    const composer = santa.page.getByLabel(`Write to ${recipient.name}`);
    await santa.page.getByRole("button", { name: "What size do you wear?" }).click();
    await expect(composer).toHaveValue("Welche Größe trägst du?");
    await languageOf("en");
    await composer.fill(note);
    await santa.page.getByRole("button", { name: "Send" }).click();
    const { page } = recipient;
    await page.goto(await inbox.link(recipient.email, "Your Secret Santa sent you a note"));
    await expect(
      page.getByRole("region", { name: "Your Secret Santa" }).getByText(note),
    ).toBeVisible();
    await expect(page.getByText(santa.name)).toHaveCount(0);
    // On a phone the thread cuts nothing of its composer, and the composer sits above the tabs.
    const size = page.viewportSize();
    await page.setViewportSize(PHONE);
    const thread = await edgesOf(page.getByRole("region", { name: "Your Secret Santa" }));
    const send = await edgesOf(page.getByRole("button", { name: "Send" }));
    const tabs = await edgesOf(page.getByRole("navigation", { name: "Main" }));
    expect(send.bottom).toBeLessThanOrEqual(thread.bottom);
    expect(thread.bottom).toBeLessThanOrEqual(tabs.top);
    if (size) await page.setViewportSize(size);
  });

  await test.step("the organizer ends the exchange", async () => {
    const { page } = organizer;
    await page.goto("/organize");
    await page.getByRole("button", { name: "End the exchange" }).click();
    const dialog = page.getByRole("dialog", { name: "End the exchange?" });
    await expectAccessible(page, "End the exchange");
    await dialog.getByRole("button", { name: "End the exchange" }).click();
    await expect(page.getByText(/^The exchange ended on/)).toBeVisible();
    await expectAccessible(page, "Organize, ended");
  });

  await test.step("the person opens The Reveal and sees their Santa", async () => {
    const { page } = recipient;
    await page.goto("/");
    await page.getByRole("button", { name: "See The Reveal" }).click();
    await expect(page.getByRole("heading", { name: "Who was your Secret Santa?" })).toBeVisible();
    // The name waits behind the tap.
    await expect(page.getByText(santa.name)).toHaveCount(0);
    await expectAccessible(page, "The Reveal, before the tap");
    await page.getByRole("button", { name: "Open" }).click();
    await expect(
      page.getByRole("region", { name: "Your Secret Santa" }).getByRole("heading", {
        name: santa.name,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: `Elf Mail with ${santa.name}` }).getByText(note),
    ).toBeVisible();
    await expectAccessible(page, "The Reveal");
  });
});

/** The top and the bottom edge of a visible element on the page, in CSS pixels. */
async function edgesOf(locator: Locator): Promise<{ top: number; bottom: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error(`${locator} has no box`);
  return { top: box.y, bottom: box.y + box.height };
}
