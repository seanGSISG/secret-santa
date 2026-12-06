import { describe, expect, it } from "vitest";
import { pathOnly } from "./page-analytics";

describe("pathOnly", () => {
  it("drops the query and the hash, so an invite token never reaches the analytics", () => {
    const event = { type: "pageview" as const, url: "https://santa.example/join?token=abc123#top" };
    expect(pathOnly(event)).toEqual({ type: "pageview", url: "https://santa.example/join" });
  });
});
