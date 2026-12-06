import { ExchangeDetail, Session } from "@secret-santa/shared";
import { type } from "arktype";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { type Database, openDatabase } from "../db/client";
import { memberships, user, verification } from "../db/schema";
import { MemoryMailTransport } from "../mail/memory";
import { INVITE_ONLY_ANSWER_MS } from "../routes/auth";
import { fillProfile, signInUser, type TestApp, testSettings } from "../testing";

const json = { "content-type": "application/json" };
const ORGANIZER = "boss@family.example";
const INVITED = "invited@family.example";
const MEMBER = "member@family.example";
/** Invited, but the invite expired unused. */
const EXPIRED = "expired@family.example";
/** Signed in while the site was open, and member of no exchange. */
const FORMER = "former@family.example";
const STRANGER = "stranger@nowhere.example";
const exchangeBody = {
  name: "Family 2026",
  budgetMinor: 5000,
  currency: "EUR",
  partyAt: "2099-12-24T18:00:00+01:00",
};

let ipCounter = 0;
const nextIp = () => {
  ipCounter = (ipCounter % 250) + 1;
  return `198.51.100.${ipCounter}`;
};

/** The first line of a mail that is a link, or an error. */
const linkIn = (text: string | undefined): string => {
  const link = text?.split("\n").find((line) => line.startsWith("http"));
  if (!link) throw new Error("The mail has no link.");
  return link;
};

/**
 * The invite-only mode, against the open mode on the same database: the open app builds the
 * people (fast, with no wait on the sign-in link), and the invite-only app answers the requests
 * under test. A session works in both, because they share the database and the secret.
 */
describe("the invite-only mode", () => {
  let database: Database;
  let openMail: MemoryMailTransport;
  let openApp: TestApp;
  let mail: MemoryMailTransport;
  let app: TestApp;
  let organizer: string;
  let exchangeId: string;
  let member: string;
  let former: string;

  const askLink = (target: TestApp, email: string) =>
    target.request(
      "/api/auth/link",
      { method: "POST", headers: json, body: JSON.stringify({ email }) },
      { remoteAddress: nextIp() },
    );

  const createExchange = (target: TestApp, cookie: string) =>
    target.request("/api/exchanges", {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify(exchangeBody),
    });

  /** Creates an exchange and returns its id. */
  const newExchange = async (target: TestApp, cookie: string) => {
    const created = await createExchange(target, cookie);
    return type({ exchange: { id: "string" } }).assert(await created.json()).exchange.id;
  };

  const invite = (target: TestApp, cookie: string, id: string, emails: string[]) =>
    target.request(`/api/exchanges/${id}/invites`, {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify({ emails }),
    });

  const userCount = async (email: string) =>
    (await database.db.select().from(user).where(eq(user.email, email))).length;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    openMail = new MemoryMailTransport(false);
    openApp = createApp({ db: database.db, mail: openMail, settings: testSettings });
    mail = new MemoryMailTransport(false);
    app = createApp({
      db: database.db,
      mail,
      settings: { ...testSettings, organizerEmails: [ORGANIZER] },
    });

    organizer = await signInUser(openApp, openMail, ORGANIZER);
    await fillProfile(openApp, organizer, "Boss");
    exchangeId = await newExchange(openApp, organizer);
    expect((await invite(openApp, organizer, exchangeId, [INVITED, MEMBER, EXPIRED])).status).toBe(
      200,
    );
    await database.db
      .update(memberships)
      .set({ inviteExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(memberships.email, EXPIRED));
    member = await signInUser(openApp, openMail, MEMBER);
    await fillProfile(openApp, member, "Member");
    const token = openMail.outbox
      .filter((sent) => sent.to === MEMBER && sent.text.includes("/join?token="))
      .at(-1)
      ?.text.split("token=")[1]
      ?.split("\n")[0];
    const accepted = await openApp.request("/api/invites/accept", {
      method: "POST",
      headers: { ...json, cookie: member },
      body: JSON.stringify({ token }),
    });
    expect(accepted.status).toBe(200);
    former = await signInUser(openApp, openMail, FORMER);
    await fillProfile(openApp, former, "Former");
  });

  afterAll(async () => {
    await database.close();
  });

  it("sends a link to an organizer, an invited person and a member, and the same answer to everyone else", async () => {
    // Everyone else: a former user, a stranger, and an invite that expired unused.
    const tokensBefore = (await database.db.select().from(verification)).length;
    const asked = [ORGANIZER.toUpperCase(), INVITED, MEMBER, FORMER, STRANGER, EXPIRED];

    const answers = await Promise.all(
      asked.map(async (email) => {
        const started = performance.now();
        const response = await askLink(app, email);
        return {
          ms: performance.now() - started,
          status: response.status,
          body: await response.json(),
        };
      }),
    );

    for (const answer of answers) {
      expect(answer.status).toBe(200);
      expect(answer.body).toEqual({ ok: true });
      // Every answer waits as long, whether a mail went out or not.
      expect(answer.ms).toBeGreaterThanOrEqual(INVITE_ONLY_ANSWER_MS - 5);
    }
    expect(mail.outbox.map((sent) => sent.to).sort()).toEqual([INVITED, ORGANIZER, MEMBER].sort());
    // A refused address gets no token and no account.
    expect((await database.db.select().from(verification)).length).toBe(tokensBefore + 3);
    expect(await userCount(STRANGER)).toBe(0);
  });

  it("lets an organizer from the open period keep the exchange, but send no invite mail", async () => {
    const old = await signInUser(openApp, openMail, "old@family.example");
    await fillProfile(openApp, old, "Old");
    const oldExchange = await newExchange(openApp, old);
    expect((await invite(openApp, old, oldExchange, ["late@family.example"])).status).toBe(200);
    const detail = ExchangeDetail.assert(
      await (
        await openApp.request(`/api/exchanges/${oldExchange}`, { headers: { cookie: old } })
      ).json(),
    );
    const late = detail.members.find((one) => one.email === "late@family.example");
    if (!late) throw new Error("The invited person is not in the exchange.");
    const sentBefore = mail.outbox.length;

    const refused = await invite(app, old, oldExchange, ["victim@nowhere.example"]);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      message: "On this site only the named organizers can send invites.",
    });
    const resend = await app.request(`/api/exchanges/${oldExchange}/members/${late.id}/invite`, {
      method: "POST",
      headers: { cookie: old },
    });
    expect(resend.status).toBe(403);
    expect(mail.outbox.length).toBe(sentBefore);

    // A named organizer still invites.
    expect((await invite(app, organizer, exchangeId, ["cousin@family.example"])).status).toBe(200);
    expect(mail.outbox.at(-1)?.to).toBe("cousin@family.example");
  });

  it("makes an account for an invited person, and none for a refused address with an older link", async () => {
    expect((await askLink(app, INVITED)).status).toBe(200);
    const invitedLink = linkIn(mail.outbox.filter((sent) => sent.to === INVITED).at(-1)?.text);
    const joined = await app.request(invitedLink);
    expect(joined.status).toBe(302);
    expect(joined.headers.get("location")).toBe(`${testSettings.appUrl}/`);
    expect(await userCount(INVITED)).toBe(1);

    // A link that the open site sent before the owner turned the mode on.
    const early = "early@nowhere.example";
    await askLink(openApp, early);
    const response = await app.request(linkIn(openMail.outbox.at(-1)?.text));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/sign-in?link=invalid");
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await userCount(early)).toBe(0);
  });

  it("lets only an organizer create an exchange, and anyone in the open mode", async () => {
    const refused = await createExchange(app, member);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      message:
        "On this site only the named organizers can create an exchange. Ask your organizer for an invite link.",
    });
    expect((await createExchange(app, organizer)).status).toBe(201);
    expect((await createExchange(openApp, former)).status).toBe(201);
  });

  it("tells each person whether they may create an exchange", async () => {
    const canCreate = async (target: TestApp, cookie: string) => {
      const me = Session.assert(
        await (await target.request("/api/me", { headers: { cookie } })).json(),
      );
      return me.user !== null && me.canCreateExchange;
    };
    expect(await canCreate(app, organizer)).toBe(true);
    expect(await canCreate(app, member)).toBe(false);
    expect(await canCreate(openApp, member)).toBe(true);
  });
});
