import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { de } from "../i18n/de";
import { en } from "../i18n/en";
import { renderInviteMail } from "./invite-mail";
import { PICTURES, renderMail } from "./layout";
import { renderMatchChangedMail, renderMatchReadyMail } from "./match-ready-mail";
import { renderSignInMail } from "./sign-in-mail";

const appUrl = "https://santa.example.com";
const pictureFolder = fileURLToPath(new URL("../../../web/public/mail/", import.meta.url));

const exchange = {
  name: "Family Christmas 2026",
  budgetMinor: 5000,
  currency: "USD",
  // 6 pm on Dec 24 in Chicago. It is Dec 25 already in UTC, the zone of the server.
  partyAt: new Date("2026-12-25T00:00:00Z"),
};
const inviteUrl = `${appUrl}/join?token=3f9c1a7e52b84d06`;
const signInUrl = `${appUrl}/api/auth/magic-link/verify?token=b71e40c9d2a6&callbackURL=%2F`;

const mails = {
  invite: {
    mail: renderInviteMail({
      appUrl,
      exchange,
      organizerName: "Nora",
      url: inviteUrl,
      timeZone: "America/Chicago",
    }),
    url: inviteUrl,
    button: "Join the exchange",
    picture: { ...PICTURES.scene, alt: en.mail.pictures.scene },
  },
  "sign-in": {
    mail: renderSignInMail({ appUrl, url: signInUrl }),
    url: signInUrl,
    button: "Sign in",
    picture: { ...PICTURES.box, alt: en.mail.pictures.box },
  },
  "match ready": {
    mail: renderMatchReadyMail({ appUrl }),
    url: `${appUrl}/`,
    button: "Open the app",
    picture: { ...PICTURES.glow, alt: en.mail.pictures.glow },
  },
  "match changed": {
    mail: renderMatchChangedMail({ appUrl }),
    url: `${appUrl}/`,
    button: "Open the app",
    picture: { ...PICTURES.glow, alt: en.mail.pictures.glow },
  },
};

/** The value of each `name="..."` attribute in the HTML, with `&amp;` read back as `&`. */
function attributes(html: string, name: string): string[] {
  return [...html.matchAll(new RegExp(` ${name}="([^"]*)"`, "g"))].map((match) =>
    (match[1] ?? "").replaceAll("&amp;", "&"),
  );
}

describe.each(Object.entries(mails))("the %s mail", (_name, { mail, url, button, picture }) => {
  it("has one picture, with an absolute address on the app and a text for a blocked picture", () => {
    expect(attributes(mail.html, "src")).toEqual([`${appUrl}/mail/${picture.file}`]);
    expect(mail.html).toContain(`alt="${picture.alt}"`);
  });

  it("links to one address only: the button, also in the shape for Outlook", () => {
    const links = attributes(mail.html, "href");
    expect(links).toEqual([url, url]);
    expect(mail.html).toContain(`>${button}</a>`);
    expect(mail.html).toContain(`>${button}</center>`);
  });

  it("has a text part with the link alone on a line", () => {
    expect(mail.text.split("\n")).toContain(url);
    expect(mail.text).not.toContain("<");
  });

  it("is a complete HTML document with a hidden preview line", () => {
    expect(mail.html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(mail.html).toContain('<html lang="en" ');
    expect(mail.html).toContain(`<title>${mail.subject}</title>`);
    expect(mail.html).toMatch(/<div style="display:none;[^"]*">[^<]+<\/div>/);
  });
});

describe("a mail in German", () => {
  it("has the German texts, the lang of the page, and the German pictures", () => {
    const mail = renderMatchReadyMail({ appUrl, locale: "de" });
    expect(mail.subject).toBe("Dein Los ist bereit");
    expect(mail.html).toContain('<html lang="de" ');
    expect(mail.html).toContain(`alt="${de.mail.pictures.glow}"`);
    expect(mail.text).toContain(de.mail.ignore);
  });

  it("shows the budget and the party in German, with a 24-hour clock", () => {
    const mail = renderInviteMail({
      appUrl,
      exchange: { ...exchange, currency: "EUR", partyAt: new Date("2026-12-24T17:30:00Z") },
      organizerName: "Nora",
      url: inviteUrl,
      timeZone: "Europe/Berlin",
      locale: "de",
    });
    expect(mail.subject).toBe("Du bist zu Family Christmas 2026 eingeladen");
    expect(mail.text).toContain("Budget: 50\u00a0€\nFeier: 24. Dez., 18:30 Uhr MEZ\n");
  });
});

describe("the invite mail", () => {
  it("shows the budget, and the party in the time zone of the organizer, with its name", () => {
    const { mail } = mails.invite;
    expect(mail.subject).toBe("You are invited to Family Christmas 2026");
    expect(mail.text).toContain("Budget: $50\nParty: Dec 24, 6 pm CST\n");
    expect(mail.html).toContain("<strong");
    expect(mail.html).toContain(">$50</strong>");
    expect(mail.html).toContain(">Dec 24, 6 pm CST</strong>");
    expect(mail.html).toContain("Budget $50. Party on Dec 24, 6 pm CST.");
  });

  it("shows the minutes of a party that does not start at a full hour, and an offset for a zone without a short name", () => {
    const mail = renderInviteMail({
      appUrl,
      exchange: { ...exchange, partyAt: new Date("2026-12-24T17:30:00Z") },
      organizerName: "Nora",
      url: inviteUrl,
      timeZone: "Europe/Berlin",
    });
    expect(mail.text).toContain("Party: Dec 24, 6:30 pm GMT+1\n");
  });

  // `Etc/Unknown` is what a browser sends when it cannot tell its zone.
  it.each([undefined, "Etc/Unknown"])("leaves the party out for the time zone %s", (timeZone) => {
    const mail = renderInviteMail({
      appUrl,
      exchange,
      organizerName: "Nora",
      url: inviteUrl,
      timeZone,
    });
    expect(mail.text).toContain("Budget: $50\n\nOpen this link");
    expect(`${mail.text}\n${mail.html}`).not.toContain("Party");
    expect(`${mail.text}\n${mail.html}`).not.toContain("Dec 2");
  });

  it("escapes the name of the exchange, the name of the organizer, and the link", () => {
    const mail = renderInviteMail({
      appUrl,
      exchange: { ...exchange, name: `<img src=x onerror="alert(1)"> & 'Co'` },
      organizerName: "<b>Nora</b>",
      url: `${inviteUrl}&next="><script>alert(2)</script>`,
      timeZone: "America/Chicago",
    });

    expect(mail.html).not.toContain("<img src=x");
    expect(mail.html).not.toContain("<b>");
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain(
      "&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;Co&#39;</h1>",
    );
    expect(mail.html).toContain("&lt;b&gt;Nora&lt;/b&gt; invites you to</p>");
    expect(mail.html).toContain(
      `href="${inviteUrl}&amp;next=&quot;&gt;&lt;script&gt;alert(2)&lt;/script&gt;"`,
    );
    // The escaped values add no picture and no link.
    expect(attributes(mail.html, "src")).toHaveLength(1);
    expect(attributes(mail.html, "href")).toHaveLength(2);
    // The text part is plain text: it keeps each value as it is.
    expect(mail.text).toContain(`<b>Nora</b> invites you to the Secret Santa exchange "<img src=x`);
  });
});

describe("the layout", () => {
  it("escapes every value of a mail", () => {
    const hostile = `<i>"it's"</i> &`;
    const escaped = "&lt;i&gt;&quot;it&#39;s&quot;&lt;/i&gt; &amp;";
    const mail = renderMail(appUrl, {
      subject: hostile,
      preview: hostile,
      picture: "box",
      lead: hostile,
      title: hostile,
      details: [{ label: hostile, value: hostile }],
      body: hostile,
      button: { label: hostile, url: `${appUrl}/?a=${hostile}` },
      note: hostile,
      text: [hostile],
    });

    expect(mail.html).not.toContain("<i>");
    // The 12 places of a value: the title of the page, the preview line, the line above the
    // title, the title, the label and the value of the pill, the paragraph, the label and the
    // link of the button (each twice: the link, and the shape for Outlook), and the note.
    expect(mail.html.split(escaped)).toHaveLength(1 + 12);
    expect(mail.subject).toBe(hostile);
    expect(mail.text).toBe(hostile);
  });

  it("draws no pill, no paragraph, and no line above the title when a mail has none", () => {
    const mail = renderMail(appUrl, {
      subject: "Subject",
      preview: "Preview",
      picture: "glow",
      title: "Title",
      button: { label: "Open the app", url: `${appUrl}/` },
      note: en.mail.ignore,
      text: ["Text"],
    });
    expect(mail.html.match(/<p /g)).toHaveLength(2);
    expect(mail.html).not.toContain("<span");
  });
});

describe("the pictures of the mails", () => {
  it("has every picture of the layout as a file", async () => {
    const files = await readdir(pictureFolder);
    for (const picture of Object.values(PICTURES)) {
      expect(files).toContain(picture.file);
    }
  });

  it("keeps each file under 100 kB, with the start of its SHA-256 in its name", async () => {
    for (const file of await readdir(pictureFolder)) {
      const content = await readFile(`${pictureFolder}${file}`);
      expect(content.byteLength, file).toBeLessThan(100_000);
      const hash = createHash("sha256").update(content).digest("hex").slice(0, 8);
      expect(file, "a changed picture needs a new name").toMatch(
        new RegExp(`^[a-z-]+\\.${hash}\\.png$`),
      );
    }
  });
});
