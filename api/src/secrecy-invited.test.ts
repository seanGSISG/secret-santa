import { AssignmentsAnswer, ExchangeDetail, MyAssignmentAnswer } from "@secret-santa/shared";
import { ArkErrors, type } from "arktype";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db/client";
import { assignments, exchanges } from "./db/schema";
import { UUID } from "./http/access";
import { afterResponseSettled } from "./http/after-response";
import { fillProfile, quietMail, signInUser, testSettings } from "./testing";

/*
 * The secrecy rule with a person who is in the draw before they join.
 *
 * The proof is the one of `secrecy.test.ts`, on a small exchange: three people who joined, and
 * Isolde, whom the organizer invited and named. Each viewer reads the same routes in two worlds
 * that differ only in the pairs of the other people, and so in who buys for Isolde and for whom
 * Isolde buys. The answers must be equal at each stage: after the draw, after the organizer
 * gives Isolde a new name, and after Isolde joins. So neither the invited person in the draw nor
 * her join tells a viewer a pair.
 */

const joined = ["Oriel", "Annika", "Bertram"] as const;
type Joined = (typeof joined)[number];
const INVITED = "Isolde";
type Name = Joined | typeof INVITED;
const ORGANIZER = "Oriel";
const everyone: readonly Name[] = [...joined, INVITED];

/** Who buys for whom: Santa to recipient. */
type Pairs = Record<Name, Name>;

/** The first world. Every viewer compares it with their second world. */
const firstWorld: Pairs = {
  Oriel: "Annika",
  Annika: "Isolde",
  Isolde: "Bertram",
  Bertram: "Oriel",
};

/** The viewers, each with their second world: their own pair as in the first, every other pair different. */
const viewers: { name: Joined; role: string; secondWorld: Pairs }[] = [
  {
    name: "Bertram",
    role: "a participant",
    secondWorld: { Bertram: "Oriel", Oriel: "Isolde", Isolde: "Annika", Annika: "Bertram" },
  },
  {
    name: ORGANIZER,
    role: "the organizer",
    secondWorld: { Oriel: "Annika", Annika: "Bertram", Bertram: "Isolde", Isolde: "Oriel" },
  },
];

const emailOf = (name: Name) => `${name.toLowerCase()}@family.example`;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

type Answer = { status: number; body: unknown };

/** Reads a body with a schema of the shared part, or throws with the summary of the errors. */
function parse<T>(schema: (data: unknown) => T | ArkErrors, body: unknown): T {
  const parsed = schema(body);
  if (parsed instanceof ArkErrors) throw new Error(parsed.summary);
  return parsed;
}

type World = Awaited<ReturnType<typeof buildWorld>>;

/**
 * Builds one world: its own database and app, the three people who joined, Isolde invited and
 * named, and the draw with `pairs`. Every world gets the same requests in the same order.
 */
async function buildWorld(pairs: Pairs) {
  const database = await openDatabase({ memory: true });
  const mail = quietMail();
  const app = createApp({ db: database.db, mail, settings: testSettings });
  const cookies = new Map<Name, string>();
  /** Each id of the setup, with what it names: the same label in every world. */
  const labels = new Map<string, string>();
  const members = new Map<Name, string>();

  const send = async (
    name: Name,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Answer> => {
    const response = await app.request(path, {
      method,
      headers: { "content-type": "application/json", cookie: cookies.get(name) ?? "" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const setUp = async (name: Name, method: string, path: string, body?: unknown) => {
    const answer = await send(name, method, path, body);
    if (answer.status >= 300) throw new Error(`${method} ${path} answered ${answer.status}`);
    return answer.body;
  };
  const signIn = async (name: Name) => {
    const cookie = await signInUser(app, mail, emailOf(name));
    await fillProfile(app, cookie, name === INVITED ? "Isolde herself" : name);
    cookies.set(name, cookie);
    const me = parse(type({ user: { id: "string" } }), await setUp(name, "GET", "/api/me"));
    labels.set(me.user.id, `<user ${name}>`);
  };
  const inviteToken = (name: Name) => {
    const token = mail.outbox
      .filter((sent) => sent.to === emailOf(name))
      .at(-1)
      ?.text.split("token=")[1]
      ?.split("\n")[0];
    if (!token) throw new Error(`No invite token in the mails to ${name}.`);
    return token;
  };

  for (const name of joined) await signIn(name);
  const created = await setUp(ORGANIZER, "POST", "/api/exchanges", {
    name: "Family 2026",
    budgetMinor: 5000,
    currency: "EUR",
    partyAt: "2099-12-24T18:00:00+01:00",
  });
  const exchangeId = parse(type({ exchange: { id: "string" } }), created).exchange.id;
  labels.set(exchangeId, "<exchange>");
  const at = (path: string) => `/api/exchanges/${exchangeId}${path}`;
  const member = (name: Name) => members.get(name) ?? "";

  await setUp(ORGANIZER, "POST", at("/invites"), { emails: everyone.slice(1).map(emailOf) });
  for (const name of joined.slice(1)) {
    await setUp(name, "POST", "/api/invites/accept", { token: inviteToken(name) });
  }
  for (const row of parse(ExchangeDetail, await setUp(ORGANIZER, "GET", at(""))).members) {
    const name = everyone.find((one) => emailOf(one) === row.email);
    if (!name) throw new Error("A member of the setup has no name.");
    members.set(name, row.id);
    labels.set(row.id, `<member ${name}>`);
  }
  const rename = (displayName: string) =>
    send(ORGANIZER, "PATCH", at(`/members/${member(INVITED)}`), {
      displayName,
      avatarColor: "rose",
    });
  if ((await rename(INVITED)).status !== 200) throw new Error("The invited person got no name.");

  const atDraw = mail.outbox.length;
  await setUp(ORGANIZER, "POST", at("/draw"), {});
  // The pairs of this world replace the random ones, before anything reads them.
  const [drawn] = await database.db
    .select({ drawId: exchanges.currentDrawId })
    .from(exchanges)
    .where(eq(exchanges.id, exchangeId));
  const drawId = drawn?.drawId;
  if (!drawId) throw new Error("The draw saved nothing.");
  labels.set(drawId, "<draw>");
  await database.db.delete(assignments).where(eq(assignments.drawId, drawId));
  await database.db.insert(assignments).values(
    everyone.map((santa) => ({
      drawId,
      santaMemberId: member(santa),
      recipientMemberId: member(pairs[santa]),
    })),
  );

  /** The answer in terms that two worlds share: an id becomes what it names, a time `<time>`. */
  const normalize = (value: unknown): unknown => {
    if (typeof value === "string") {
      if (UUID.test(value)) return labels.get(value) ?? "<new id>";
      return ISO_TIME.test(value) ? "<time>" : value;
    }
    if (Array.isArray(value)) return value.map(normalize);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, normalize(item)]));
    }
    return value;
  };

  return {
    database,
    mail,
    atDraw,
    at,
    send,
    rename,
    member,
    /** Isolde signs in, writes her own profile, and accepts the invite: one time for each world. */
    join: async () => {
      if (cookies.has(INVITED)) return;
      const token = inviteToken(INVITED);
      await signIn(INVITED);
      await setUp(INVITED, "POST", "/api/invites/accept", { token });
    },
    /** Every read of a member, as the viewer, in the terms that two worlds share. */
    reads: async (viewer: Joined) => {
      const paths = ["", "/progress", "/my-assignment", "/person/ideas", "/mail", "/draw-check"];
      const answers = [await send(viewer, "GET", "/api/exchanges")];
      for (const path of paths) answers.push(await send(viewer, "GET", at(path)));
      for (const answer of answers) expect(answer.status, "a server error").toBeLessThan(500);
      return normalize(answers);
    },
  };
}

describe("the secrecy rule with an invited person in the draw", () => {
  const worlds = new Map<Joined, [World, World]>();

  beforeAll(async () => {
    for (const viewer of viewers) {
      worlds.set(viewer.name, [await buildWorld(firstWorld), await buildWorld(viewer.secondWorld)]);
    }
  }, 60_000);

  afterAll(async () => {
    for (const world of [...worlds.values()].flat()) await world.database.close();
  });

  const worldsOf = (viewer: Joined): [World, World] => {
    const pair = worlds.get(viewer);
    if (!pair) throw new Error(`No worlds for ${viewer}.`);
    return pair;
  };

  describe.each(viewers)("as $name, $role", ({ name }) => {
    it("reads the same after the draw, after a new name of the invited person, and after her join", async () => {
      const [first, second] = worldsOf(name);

      const afterDraw = await first.reads(name);
      expect(await second.reads(name), "after the draw").toEqual(afterDraw);
      if (name !== ORGANIZER) {
        // The person of this viewer is not Isolde: only the organizer and her Santa read her.
        expect(JSON.stringify(afterDraw)).not.toContain(INVITED);
        expect(JSON.stringify(afterDraw)).not.toContain(first.member(INVITED));
      }

      const renamed = [await first.rename("Aunt Isolde"), await second.rename("Aunt Isolde")];
      expect(renamed).toEqual([
        { status: 200, body: { ok: true } },
        { status: 200, body: { ok: true } },
      ]);
      expect(await second.reads(name), "after the new name").toEqual(await first.reads(name));

      await first.join();
      await second.join();
      const afterJoin = await first.reads(name);
      expect(await second.reads(name), "after the join").toEqual(afterJoin);
      // The join is the same news for everyone: Isolde is a member whom every person reads.
      expect(JSON.stringify(afterJoin)).toContain("Isolde herself");
      expect(afterJoin).not.toEqual(afterDraw);
    });
  });

  it("shows the pairs to the organizer behind hold-to-view, and to Isolde her own person", async () => {
    // So the worlds do differ, and the comparison above sees a pair when an answer holds one.
    const [first, second] = worldsOf(ORGANIZER);
    await first.join();
    await second.join();
    const list = async (world: World) =>
      parse(AssignmentsAnswer, (await world.send(ORGANIZER, "GET", world.at("/assignments"))).body)
        .assignments.map((pair) => `${pair.santa.displayName} to ${pair.recipient.displayName}`)
        .sort();
    expect(await list(first)).not.toEqual(await list(second));
    expect(await list(first)).toContain("Annika to Isolde herself");

    const mine = async (world: World) =>
      parse(MyAssignmentAnswer, (await world.send(INVITED, "GET", world.at("/my-assignment"))).body)
        .assignment?.recipient.displayName;
    expect([await mine(first), await mine(second)]).toEqual(["Bertram", "Oriel"]);
  });

  it("mails the match to the people who joined only, and no mail names another member", async () => {
    for (const world of [...worlds.values()].flat()) {
      await world.join();
      await afterResponseSettled();
      const sent = world.mail.outbox.slice(world.atDraw);
      const ready = sent.filter((one) => one.subject === "Your match is ready");
      expect(ready.map((one) => one.to).sort()).toEqual(joined.map(emailOf).sort());
      // After the draw Isolde gets her sign-in link, and nobody gets a mail about her join.
      expect(sent.filter((one) => !ready.includes(one)).map((one) => one.to)).toEqual([
        emailOf(INVITED),
      ]);
      for (const one of sent) {
        const text = `${one.subject}\n${one.text}\n${one.html}`;
        for (const name of everyone) {
          if (emailOf(name) === one.to) continue;
          expect(text, one.subject).not.toContain(name);
          expect(text, one.subject).not.toContain(world.member(name));
        }
      }
    }
  });
});
