import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { type Database, openDatabase } from "../db/client";
import { verification } from "../db/schema";
import { MemoryMailTransport } from "../mail/memory";
import type { MailTransport } from "../mail/transport";
import { quietMail, testSettings } from "../testing";

/** One unique network per request, so that only the rule under test counts. */
let ipCounter = 0;
const nextIp = (): string => {
  ipCounter = (ipCounter % 250) + 1;
  return `198.51.100.${ipCounter}`;
};

describe("the sign-in link", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = new MemoryMailTransport(false);
    app = createApp({ db: database.db, mail, settings: testSettings });
  });

  afterAll(async () => {
    await database.close();
  });

  /** Asks for a link and returns the API answer. The address of the connection is the limit key. */
  const requestLink = (email: string, next?: string, ip = nextIp()) =>
    app.request(
      "/api/auth/link",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(next === undefined ? { email } : { email, next }),
      },
      { remoteAddress: ip },
    );

  /** The link of the last mail in the inbox. */
  const lastLink = (): string => {
    const last = mail.outbox.at(-1);
    const link = last?.text.split("\n").find((line) => line.startsWith("http"));
    if (!link) throw new Error("The last mail has no link.");
    return link;
  };

  /** Runs the full flow for one address and returns the session cookie. */
  const signIn = async (email: string): Promise<string> => {
    await requestLink(email);
    const response = await app.request(lastLink());
    const cookie = response.headers
      .getSetCookie()
      .find((value) => value.startsWith("better-auth.session_token="))
      ?.split(";")[0];
    if (!cookie) throw new Error("The link set no session cookie.");
    return cookie;
  };

  it("sends one mail with the link and no password", async () => {
    const response = await requestLink("alice@family.example", "/today");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(mail.outbox).toHaveLength(1);

    const sent = mail.outbox[0];
    expect(sent?.to).toBe("alice@family.example");
    expect(sent?.subject).toBe("Sign in to Secret Santa");
    expect(sent?.text).toContain("http://localhost:5173/api/auth/magic-link/verify?token=");
    expect(sent?.html).toContain("<a href=");
    // Exactly one link, and no password anywhere.
    expect(
      sent?.text.match(/http:\/\/localhost:5173\/api\/auth\/magic-link\/verify\?/g),
    ).toHaveLength(1);
    expect(sent?.text.includes("password")).toBe(false);
    expect(sent?.subject.includes("password")).toBe(false);
  });

  it("signs the person in: the link redirects to next and sets an HTTP-only cookie", async () => {
    await requestLink("signed-in@family.example", "/today");
    const link = lastLink();
    const response = await app.request(link);

    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location") ?? "", testSettings.appUrl);
    expect(location.origin + location.pathname + location.search).toBe(
      `${testSettings.appUrl}/today`,
    );

    const setCookie = response.headers
      .getSetCookie()
      .find((value) => value.startsWith("better-auth.session_token="));
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);

    const cookie = setCookie?.split(";")[0];
    const me = await app.request("/api/me", { headers: { cookie: cookie ?? "" } });
    expect(await me.json()).toEqual({
      user: { id: expect.any(String), email: "signed-in@family.example" },
      profile: null,
      canCreateExchange: true,
    });
  });

  it("accepts a link one time only: the second use lands on the invalid-link page with no session", async () => {
    await requestLink("one-time@family.example", "/today");
    const link = lastLink();
    await app.request(link);

    const second = await app.request(link);
    expect(second.status).toBe(302);
    expect(second.headers.get("location")).toBe("/sign-in?link=invalid");
    expect(
      second.headers.getSetCookie().some((value) => value.startsWith("better-auth.session_token=")),
    ).toBe(false);
  });

  it("stores the one-time token as a hash: no row of the table holds it, and the link still signs in", async () => {
    await requestLink("hashed@family.example", "/today");
    const link = lastLink();
    const token = new URL(link).searchParams.get("token");
    expect(token).toBeTruthy();

    const rows = await database.db.select().from(verification);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.identifier.includes(token ?? "")).toBe(false);
      expect(row.value.includes(token ?? "")).toBe(false);
    }

    const response = await app.request(link);
    expect(response.status).toBe(302);
    expect(new URL(response.headers.get("location") ?? "", testSettings.appUrl).pathname).toBe(
      "/today",
    );
    expect(
      response.headers
        .getSetCookie()
        .some((value) => value.startsWith("better-auth.session_token=")),
    ).toBe(true);
  });

  it("refuses a link that is older than 15 minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    try {
      await requestLink("late@family.example", "/today");
      const link = lastLink();
      vi.setSystemTime(new Date(Date.now() + 16 * 60 * 1000));

      const response = await app.request(link);
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe("/sign-in?link=invalid");
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a wrong token", async () => {
    const response = await app.request(
      "http://localhost:5173/api/auth/magic-link/verify?token=not-a-real-token&callbackURL=%2Ftoday",
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/sign-in?link=invalid");
  });

  it.each([
    ["31 letters", "a".repeat(31)],
    ["32 characters with a digit", `${"a".repeat(31)}1`],
  ])("refuses a token of the wrong shape: %s sets no cookie", async (_case, token) => {
    const response = await app.request(
      `http://localhost:5173/api/auth/magic-link/verify?token=${token}&callbackURL=%2Ftoday`,
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/sign-in?link=invalid");
    expect(
      response.headers
        .getSetCookie()
        .some((value) => value.startsWith("better-auth.session_token=")),
    ).toBe(false);
  });

  it("refuses a verify query with no token: the invalid page, no cookie", async () => {
    const response = await app.request(
      "http://localhost:5173/api/auth/magic-link/verify?callbackURL=%2Ftoday",
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/sign-in?link=invalid");
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("signs the person in when next itself carries an error query", async () => {
    await requestLink("query-owner@family.example", "/today?error=session-expired");
    const response = await app.request(lastLink());

    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location") ?? "", testSettings.appUrl);
    expect(location.origin + location.pathname + location.search).toBe(
      `${testSettings.appUrl}/today?error=session-expired`,
    );
    expect(
      response.headers
        .getSetCookie()
        .some((value) => value.startsWith("better-auth.session_token=")),
    ).toBe(true);
  });

  it("answers 405 on HEAD and burns no token: the same link still signs in", async () => {
    await requestLink("head@family.example", "/today");
    const link = lastLink();

    const head = await app.request(link, { method: "HEAD" });
    expect(head.status).toBe(405);

    const response = await app.request(link);
    expect(response.status).toBe(302);
    expect(new URL(response.headers.get("location") ?? "", testSettings.appUrl).pathname).toBe(
      "/today",
    );
    expect(
      response.headers
        .getSetCookie()
        .some((value) => value.startsWith("better-auth.session_token=")),
    ).toBe(true);
  });

  it.each([
    ["an absolute next", "https://evil.example"],
    ["a next with two slashes", "//evil.example"],
    ["a next without a slash", "today"],
    ["a next with a backslash", "/\\evil.example"],
    ["a next with a tab", "/\t/evil.example"],
    ["a next with a line feed", "/\n/evil.example"],
    ["a next with a carriage return", "/\r/evil.example"],
    ["a next with a backslash after the slash", "/\\/evil.example"],
    ["a next with two backslashes", "/\\\\evil.example"],
  ])("answers 400 when the request has %s", async (_case, next) => {
    const response = await requestLink("next@family.example", next);
    expect(response.status).toBe(400);
    const answer: unknown = await response.json();
    expect(answer).toMatchObject({ message: expect.stringContaining("next") });
  });

  it.each([
    ["a backslash", "/\\evil.example"],
    ["a tab", "/\t/evil.example"],
    ["a line feed", "/\n/evil.example"],
    ["a carriage return", "/\r/evil.example"],
    ["a backslash after the slash", "/\\/evil.example"],
    ["two backslashes", "/\\\\evil.example"],
  ])(
    "sends no person to another origin when the verify callbackURL has %s",
    async (_case, callbackUrl) => {
      const token = "a".repeat(32);
      const response = await app.request(
        `http://localhost:5173/api/auth/magic-link/verify?token=${token}&callbackURL=${encodeURIComponent(callbackUrl)}`,
      );

      expect(response.status).toBe(302);
      const location = response.headers.get("location") ?? "";
      expect(location.includes("evil.example")).toBe(false);
      expect(location).toBe("/sign-in?link=invalid");
      expect(
        response.headers
          .getSetCookie()
          .some((value) => value.startsWith("better-auth.session_token=")),
      ).toBe(false);
    },
  );

  it.each(["errorCallbackURL", "newUserCallbackURL"])(
    "refuses a verify query that carries %s",
    async (key) => {
      const token = "b".repeat(32);
      const response = await app.request(
        `http://localhost:5173/api/auth/magic-link/verify?token=${token}&${key}=%2Ftoday`,
      );

      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe("/sign-in?link=invalid");
      expect(
        response.headers
          .getSetCookie()
          .some((value) => value.startsWith("better-auth.session_token=")),
      ).toBe(false);
    },
  );

  it.each([
    ["a letter outside ASCII", "jörg@family.example"],
    ["a top-level domain of one letter", "a@b.c"],
    ["a label after the last dot is short", "a@x.y.z"],
    ["a trailing dot", "a@b.c."],
    ["a control character", "a\u0000b@family.example"],
  ])("answers 400 when the email has %s", async (_case, email) => {
    const response = await requestLink(email);
    expect(response.status).toBe(400);
    const answer: unknown = await response.json();
    expect(answer).toMatchObject({ message: expect.stringContaining("email") });
  });

  it("signs a person in whose address has a plus tag and a dot in the local part", async () => {
    const cookie = await signIn("first.last+list@family.example");

    const me = await app.request("/api/me", { headers: { cookie } });
    expect(await me.json()).toMatchObject({
      user: { email: "first.last+list@family.example" },
    });
  });

  it("answers the same for an unknown address as for a known address", async () => {
    await signIn("known@family.example");

    const known = await requestLink("known@family.example");
    const unknown = await requestLink("stranger@nowhere.example");

    expect(known.status).toBe(unknown.status);
    expect(await known.json()).toEqual(await unknown.json());
  });

  it("signs the person out: the session cookie stops working", async () => {
    const cookie = await signIn("out@family.example");

    const response = await app.request("/api/auth/sign-out", {
      method: "POST",
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });

    const me = await app.request("/api/me", { headers: { cookie } });
    expect(await me.json()).toEqual({ user: null });
  });

  it("answers ok on sign-out when nobody is signed in", async () => {
    const response = await app.request("/api/auth/sign-out", { method: "POST" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("writes no token of the link to the log during the complete flow", async () => {
    const captured: string[] = [];
    const spies = [
      vi.spyOn(console, "log"),
      vi.spyOn(console, "info"),
      vi.spyOn(console, "warn"),
      vi.spyOn(console, "error"),
      vi.spyOn(console, "debug"),
    ];
    for (const spy of spies) {
      spy.mockImplementation((...args: unknown[]) => {
        captured.push(args.map(String).join(" "));
      });
    }

    try {
      const cookie = await signIn("quiet@family.example");
      const token = new URL(lastLink()).searchParams.get("token");
      expect(token).toBeTruthy();

      await app.request("/api/me", { headers: { cookie } });
      await app.request("/api/auth/sign-out", { method: "POST", headers: { cookie } });
      await app.request("http://localhost:5173/api/auth/magic-link/verify?token=not-a-real-token");

      for (const line of captured) {
        expect(line.includes(token ?? "")).toBe(false);
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("writes the mail in the language of the request", async () => {
    const before = mail.outbox.length;
    const response = await app.request(
      "/api/auth/link",
      {
        method: "POST",
        headers: { "content-type": "application/json", "accept-language": "de-DE, de;q=0.9" },
        body: JSON.stringify({ email: "greta@family.example" }),
      },
      { remoteAddress: nextIp() },
    );

    expect(response.status).toBe(200);
    expect(mail.outbox).toHaveLength(before + 1);
    const sent = mail.outbox.at(-1);
    expect(sent?.subject).toBe("Bei Secret Santa anmelden");
    expect(sent?.html).toContain('<html lang="de" ');
  });
});

describe("the rate limits of the sign-in link", () => {
  let database: Database;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
  });

  afterAll(async () => {
    await database.close();
  });

  /** A fresh app, so that the counters of one test do not leak into the next. */
  const freshApp = (mail: MailTransport = quietMail(), clientIpHeader = "") =>
    createApp({
      db: database.db,
      mail,
      settings: { ...testSettings, clientIpHeader },
    });

  /** One request for a link, with the address of the connection of the caller. */
  const ask = (
    app: ReturnType<typeof createApp>,
    email: string,
    remoteAddress: string,
    headers: Record<string, string> = {},
  ) =>
    app.request(
      "/api/auth/link",
      {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({ email }),
      },
      { remoteAddress },
    );

  it("answers 429 with Retry-After on the sixth request for one address in 15 minutes", async () => {
    const app = freshApp();
    for (let i = 0; i < 5; i += 1) {
      const response = await ask(app, "flood@family.example", `198.51.100.${i}`);
      expect(response.status).toBe(200);
    }

    const sixth = await ask(app, "flood@family.example", "198.51.100.99");

    expect(sixth.status).toBe(429);
    expect(sixth.headers.get("retry-after")).toMatch(/^\d+$/);
    const answer: unknown = await sixth.json();
    expect(answer).toMatchObject({ message: expect.stringContaining("sign-in links") });
  });

  it("answers 429 on the fifty-first request from one network in 15 minutes", async () => {
    const app = freshApp();
    for (let i = 0; i < 50; i += 1) {
      const response = await ask(app, `person${i}@family.example`, "203.0.113.7");
      expect(response.status).toBe(200);
    }

    const fiftyFirst = await ask(app, "onemore@family.example", "203.0.113.7");

    expect(fiftyFirst.status).toBe(429);
  });

  it("gives each connection address its own limit when no header is trusted", async () => {
    const app = freshApp();
    for (let i = 0; i < 49; i += 1) {
      const response = await ask(app, `spread${i}@family.example`, "198.51.100.1");
      expect(response.status).toBe(200);
    }

    const otherAddress = await ask(app, "another@family.example", "198.51.100.2");

    expect(otherAddress.status).toBe(200);
  });

  it("reads the address from the header that the settings name, and from no other header", async () => {
    const app = freshApp(quietMail(), "x-vercel-forwarded-for");
    const trusted = { "x-vercel-forwarded-for": "198.51.100.7" };

    for (let i = 0; i < 50; i += 1) {
      const response = await ask(app, `person${i}@family.example`, "203.0.113.99", trusted);
      expect(response.status).toBe(200);
    }

    const fiftyFirst = await ask(app, "onemore@family.example", "203.0.113.99", trusted);
    expect(fiftyFirst.status).toBe(429);

    // The client sends `x-forwarded-for` itself. It is not the trusted header, so it changes
    // nothing: the limit still counts the address of the trusted header.
    const spoofed = await ask(app, "spoof@family.example", "203.0.113.99", {
      ...trusted,
      "x-forwarded-for": "203.0.113.1",
    });
    expect(spoofed.status).toBe(429);

    const freshAddress = await ask(app, "fresh@family.example", "203.0.113.99", {
      "x-vercel-forwarded-for": "198.51.100.8",
      "x-forwarded-for": "198.51.100.7",
    });
    expect(freshAddress.status).toBe(200);
  });

  it("slows a known address exactly as much as an unknown address", async () => {
    const mail = new MemoryMailTransport(false);
    const app = freshApp(mail);

    // A known address: a person who has signed in before.
    await ask(app, "member@family.example", "203.0.113.50");
    const link = mail.outbox
      .at(-1)
      ?.text.split("\n")
      .find((line) => line.startsWith("http"));
    if (!link) throw new Error("The mail has no link.");
    await app.request(link);

    // The known address has one request counted already (the sign-in link above), so four
    // more stay allowed. The unknown address starts at zero, so five stay allowed.
    for (let i = 0; i < 4; i += 1) {
      expect((await ask(app, "member@family.example", `203.0.113.${60 + i}`)).status).toBe(200);
    }
    for (let i = 0; i < 5; i += 1) {
      expect((await ask(app, "ghost@nowhere.example", `203.0.113.${70 + i}`)).status).toBe(200);
    }

    const known = await ask(app, "member@family.example", "203.0.113.80");
    const unknown = await ask(app, "ghost@nowhere.example", "203.0.113.81");

    expect(known.status).toBe(unknown.status);
    expect(await known.json()).toEqual(await unknown.json());
  });
});

describe("the session cookie", () => {
  let database: Database;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
  });

  afterAll(async () => {
    await database.close();
  });

  /** Signs one person in on an app whose public address is `appUrl`, and returns the session cookie. */
  const sessionCookie = async (appUrl: string): Promise<string> => {
    const mail = new MemoryMailTransport(false);
    const app = createApp({ db: database.db, mail, settings: { ...testSettings, appUrl } });
    await app.request(
      "/api/auth/link",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "cookie@family.example" }),
      },
      { remoteAddress: "198.51.100.1" },
    );
    const link = mail.outbox
      .at(-1)
      ?.text.split("\n")
      .find((line) => line.startsWith("http"));
    if (!link) throw new Error("The mail has no link.");
    const response = await app.request(link);
    expect(response.status).toBe(302);
    const cookie = response.headers
      .getSetCookie()
      .find((value) => value.includes("better-auth.session_token="));
    if (!cookie) throw new Error("The verify answer set no session cookie.");
    return cookie;
  };

  it("follows the scheme of the public address: HTTPS sets Secure and the __Secure- prefix", async () => {
    const cookie = await sessionCookie("https://santa.example");

    expect(cookie.startsWith("__Secure-better-auth.session_token=")).toBe(true);
    expect(cookie).toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*SameSite=Lax/i);
    // 45 days, the length of the session.
    expect(cookie).toMatch(/;\s*Max-Age=3888000/i);
  });

  it("follows the scheme of the public address: plain HTTP sets no Secure and no prefix", async () => {
    const cookie = await sessionCookie(testSettings.appUrl);

    expect(cookie.startsWith("better-auth.session_token=")).toBe(true);
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*SameSite=Lax/i);
    expect(cookie).toMatch(/;\s*Max-Age=3888000/i);
    expect(/;\s*Secure/i.test(cookie)).toBe(false);
  });
});
