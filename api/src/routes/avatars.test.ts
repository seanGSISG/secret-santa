import { AvatarsAnswer, CHARACTER_AVATARS } from "@secret-santa/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import type { AvatarStore } from "../avatars/store";
import { type Database, openDatabase } from "../db/client";
import { MemoryMailTransport } from "../mail/memory";
import { signInUser, testSettings } from "../testing";

const IMAGE = new Uint8Array([82, 73, 70, 70]);
const ETAG = '"avatar-v1"';

/** A store that holds every character but Sam, as bytes in memory. */
const fakeStore: AvatarStore = {
  enabled: true,
  get: async (id, ifNoneMatch) => {
    if (id === "sam") return null;
    if (ifNoneMatch === ETAG) return { status: 304, etag: ETAG };
    return {
      status: 200,
      body: new Blob([IMAGE]).stream(),
      contentType: "image/webp",
      etag: ETAG,
    };
  },
};

describe("the avatar routes", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  let withStore: ReturnType<typeof createApp>;
  let withoutStore: ReturnType<typeof createApp>;
  let cookie: string;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = new MemoryMailTransport(false);
    withStore = createApp({ db: database.db, mail, settings: testSettings, avatars: fakeStore });
    withoutStore = createApp({ db: database.db, mail, settings: testSettings });
    cookie = await signInUser(withStore, mail, "avatar@family.example");
  });

  afterAll(async () => {
    await database.close();
  });

  it("answers 401 to a person who is not signed in", async () => {
    expect((await withStore.request("/api/avatars")).status).toBe(401);
    expect((await withStore.request("/api/avatars/rudolph")).status).toBe(401);
  });

  it("lists every character with the address of its image", async () => {
    const response = await withStore.request("/api/avatars", { headers: { cookie } });
    const answer = AvatarsAnswer.assert(await response.json());
    expect(answer.characters.map((character) => character.id)).toEqual([...CHARACTER_AVATARS]);
    expect(answer.characters[0]).toEqual({
      id: "bumble",
      name: "Bumble",
      url: "/api/avatars/bumble",
    });
  });

  it("lists no character when the deployment has no avatar storage", async () => {
    const response = await withoutStore.request("/api/avatars", { headers: { cookie } });
    expect(await response.json()).toEqual({ characters: [] });
    expect(
      (await withoutStore.request("/api/avatars/rudolph", { headers: { cookie } })).status,
    ).toBe(404);
  });

  it("serves the image with its type, its ETag and a private cache", async () => {
    const response = await withStore.request("/api/avatars/rudolph", { headers: { cookie } });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("etag")).toBe(ETAG);
    expect(response.headers.get("cache-control")).toBe("private, max-age=86400");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(IMAGE);
  });

  it("answers 304 when the browser has the current image", async () => {
    const response = await withStore.request("/api/avatars/rudolph", {
      headers: { cookie, "if-none-match": ETAG },
    });
    expect(response.status).toBe(304);
    expect(await response.text()).toBe("");
  });

  it("answers 404 for a name that is not a character, and for a file the store lacks", async () => {
    for (const path of ["/api/avatars/grinch", "/api/avatars/..%2Fsecret", "/api/avatars/sam"]) {
      expect((await withStore.request(path, { headers: { cookie } })).status).toBe(404);
    }
  });
});
