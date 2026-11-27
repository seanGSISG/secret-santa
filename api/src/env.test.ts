import { describe, expect, it } from "vitest";
import { readEnv } from "./env";

describe("the settings of the API", () => {
  it("uses port 3001 when PORT is not set", () => {
    expect(readEnv({ PATH: "/usr/bin" })).toEqual({ port: 3001 });
    expect(readEnv({ PORT: "4000" })).toEqual({ port: 4000 });
  });

  it("throws a message for the person when PORT is not a number", () => {
    expect(() => readEnv({ PORT: "http" })).toThrow(/PORT/);
  });
});
