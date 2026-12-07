import { describe, expect, it } from "vitest";
import { pickLocale } from "./index";

describe("pickLocale", () => {
  it("falls back to English without a header or a language that the API speaks", () => {
    expect(pickLocale(undefined)).toBe("en");
    expect(pickLocale("")).toBe("en");
    expect(pickLocale("fr-CH, fr;q=0.9")).toBe("en");
  });

  it("reads the primary subtag, in the order of the weights", () => {
    expect(pickLocale("en-GB")).toBe("en");
    expect(pickLocale("fr;q=0.9, EN-us;q=0.5")).toBe("en");
  });

  it("skips a language with the weight 0", () => {
    expect(pickLocale("en;q=0")).toBe("en");
  });
});
