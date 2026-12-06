import { Session } from "@secret-santa/shared";
import { type } from "arktype";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { type Database, openDatabase } from "../db/client";
import { profiles } from "../db/schema";
import { MemoryMailTransport } from "../mail/memory";
import { testSettings } from "../testing";

describe("the profile", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  let app: ReturnType<typeof createApp>;
  let cookie: string;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = new MemoryMailTransport(false);
    app = createApp({ db: database.db, mail, settings: testSettings });

    await app.request(
      "/api/auth/link",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "profiled@family.example" }),
      },
      { remoteAddress: "198.51.100.1" },
    );
    const link = mail.outbox
      .at(-1)
      ?.text.split("\n")
      .find((line) => line.startsWith("http"));
    if (!link) throw new Error("The mail has no link.");
    const signedIn = await app.request(link);
    cookie =
      signedIn.headers
        .getSetCookie()
        .find((value) => value.startsWith("better-auth.session_token="))
        ?.split(";")[0] ?? "";
    expect(cookie).not.toBe("");
  });

  afterAll(async () => {
    await database.close();
  });

  const validProfile = {
    displayName: "Alice",
    avatarColor: "amber",
    hints: ["tea from the high mountains", "wool socks"],
    pleaseNo: "no scented candles",
    funFacts: ["I once met Santa", "I bake stollen"],
  };

  const putProfile = (body: unknown) =>
    app.request("/api/me/profile", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });

  /** Reads `/api/me` with the `Session` schema and returns the profile of the person. */
  const myProfile = async () => {
    const me = await app.request("/api/me", { headers: { cookie } });
    const parsed = Session(await me.json());
    if (parsed instanceof type.errors) throw new Error("The /api/me answer is not a Session.");
    if (parsed.user === null) throw new Error("The person is not signed in.");
    return parsed.profile;
  };

  it("creates the profile of the person who is signed in", async () => {
    const response = await putProfile(validProfile);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(await myProfile()).toEqual({ ...validProfile, avatarCharacter: null });
  });

  it("updates the profile without keeping the old values", async () => {
    const changed = { ...validProfile, displayName: "Alicia", avatarColor: "pine", funFacts: [] };
    const response = await putProfile(changed);
    expect(response.status).toBe(200);
    expect(await myProfile()).toEqual({ ...changed, funFacts: [], avatarCharacter: null });
  });

  it("fills funFacts with an empty list when the person sends none", async () => {
    const withoutFacts = {
      displayName: "Alicia",
      avatarColor: "pine",
      hints: ["tea from the high mountains"],
      pleaseNo: "",
    };
    const response = await putProfile(withoutFacts);
    expect(response.status).toBe(200);
    expect(await myProfile()).toEqual({ ...withoutFacts, funFacts: [], avatarCharacter: null });
  });

  it("saves the character avatar, keeps it when a body does not name it, and removes it with null", async () => {
    expect((await putProfile({ ...validProfile, avatarCharacter: "rudolph" })).status).toBe(200);
    expect((await myProfile())?.avatarCharacter).toBe("rudolph");

    // A body without the field (a page from before the characters) changes the rest only.
    expect((await putProfile({ ...validProfile, displayName: "Alba" })).status).toBe(200);
    expect(await myProfile()).toMatchObject({ displayName: "Alba", avatarCharacter: "rudolph" });

    expect((await putProfile({ ...validProfile, avatarCharacter: null })).status).toBe(200);
    expect((await myProfile())?.avatarCharacter).toBeNull();
  });

  it("reads a stored character that the code does not know as no character", async () => {
    expect((await putProfile({ ...validProfile, avatarCharacter: "rudolph" })).status).toBe(200);
    // The column has no check: a newer release, or a character that was removed, left this id.
    await database.db.update(profiles).set({ avatarCharacter: "abominable-snowman" });
    expect((await myProfile())?.avatarCharacter).toBeNull();
  });

  it("answers 401 when nobody is signed in", async () => {
    const response = await app.request("/api/me/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(validProfile),
    });
    expect(response.status).toBe(401);
    const answer: unknown = await response.json();
    expect(answer).toMatchObject({ message: expect.any(String) });
  });

  it.each([
    [
      "the display name is empty",
      { displayName: "", avatarColor: "amber", hints: ["x"], pleaseNo: "" },
    ],
    [
      "the display name is longer than 40 characters",
      { displayName: "a".repeat(41), avatarColor: "amber", hints: ["x"], pleaseNo: "" },
    ],
    [
      "the avatar colour is not one of the five hues",
      { displayName: "Alice", avatarColor: "chartreuse", hints: ["x"], pleaseNo: "" },
    ],
    ["the character avatar is not one of the list", { ...validProfile, avatarCharacter: "grinch" }],
    ["the character avatar is not a text", { ...validProfile, avatarCharacter: 3 }],
    ["there is no hint", { displayName: "Alice", avatarColor: "amber", hints: [], pleaseNo: "" }],
    [
      "there are four hints",
      { displayName: "Alice", avatarColor: "amber", hints: ["a", "b", "c", "d"], pleaseNo: "" },
    ],
    [
      "a hint is longer than 80 characters",
      { displayName: "Alice", avatarColor: "amber", hints: ["x".repeat(81)], pleaseNo: "" },
    ],
    [
      "the please-no line is longer than 160 characters",
      { displayName: "Alice", avatarColor: "amber", hints: ["x"], pleaseNo: "x".repeat(161) },
    ],
    [
      "there are six fun facts",
      {
        displayName: "Alice",
        avatarColor: "amber",
        hints: ["x"],
        pleaseNo: "",
        funFacts: ["a", "b", "c", "d", "e", "f"],
      },
    ],
    [
      "a fun fact is longer than 80 characters",
      {
        displayName: "Alice",
        avatarColor: "amber",
        hints: ["x"],
        pleaseNo: "",
        funFacts: ["x".repeat(81)],
      },
    ],
    ["the schema does not name a field", { ...validProfile, admin: true }],
    [
      "the display name has a NUL byte",
      { displayName: "A\u0000lice", avatarColor: "amber", hints: ["x"], pleaseNo: "" },
    ],
    [
      "a hint has a NUL byte",
      { displayName: "Alice", avatarColor: "amber", hints: ["x\u0000"], pleaseNo: "" },
    ],
    [
      "the please-no line has a NUL byte",
      { displayName: "Alice", avatarColor: "amber", hints: ["x"], pleaseNo: "no\u0000" },
    ],
    [
      "a fun fact has a NUL byte",
      {
        displayName: "Alice",
        avatarColor: "amber",
        hints: ["x"],
        pleaseNo: "",
        funFacts: ["I once met Santa\u0000"],
      },
    ],
  ])("answers 400 when %s", async (_case, body) => {
    const response = await putProfile(body);
    expect(response.status).toBe(400);
    const answer: unknown = await response.json();
    expect(answer).toMatchObject({ message: expect.any(String) });
  });
});
