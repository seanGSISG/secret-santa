import { describe, expect, it } from "vitest";
import { pickLocale, requestedLocale, storedLocale } from "./index";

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

  it("picks German", () => {
    expect(pickLocale("de-AT")).toBe("de");
    expect(pickLocale("fr-CH, fr;q=0.9, de;q=0.8, en;q=0.7")).toBe("de");
    expect(pickLocale("en;q=0.5, de;q=0.9")).toBe("de");
    expect(pickLocale("en, de")).toBe("en");
  });

  it("skips a language with the weight 0", () => {
    expect(pickLocale("en;q=0")).toBe("en");
    expect(pickLocale("de;q=0, en;q=0.1")).toBe("en");
  });

  it("reads the name of the weight in any case", () => {
    expect(pickLocale("de;Q=0, en;q=0.9")).toBe("en");
    expect(pickLocale("en;Q=0.2, de;q=0.9")).toBe("de");
  });

  it("reads the wildcard as every language that the header does not name", () => {
    expect(pickLocale("en;q=0, *;q=1")).toBe("de");
    expect(pickLocale("fr, *;q=0.5")).toBe("en");
    expect(pickLocale("fr, *;q=0.5, en;q=0.1")).toBe("de");
    expect(pickLocale("en-GB;q=0, *")).toBe("de");
    expect(pickLocale("de, en;q=0, *;q=0.5")).toBe("de");
    expect(pickLocale("*;q=0")).toBe("en");
  });
});

describe("storedLocale", () => {
  it("is the stored language, or English for none or one that the API does not speak", () => {
    expect(storedLocale("de")).toBe("de");
    expect(storedLocale(null)).toBe("en");
    expect(storedLocale(undefined)).toBe("en");
    expect(storedLocale("fr")).toBe("en");
  });
});

describe("requestedLocale", () => {
  it("is undefined without a header, so that the stored language stays", () => {
    expect(requestedLocale(new Headers())).toBeUndefined();
    expect(requestedLocale(new Headers({ "accept-language": " " }))).toBeUndefined();
    expect(requestedLocale(new Headers({ "accept-language": "de-AT" }))).toBe("de");
  });

  it("is undefined when the header accepts no language of the API, while the answer is English", () => {
    for (const header of ["fr", "fr, en;q=0, de;q=0", "*;q=0", "de;q=0, en;q=0"]) {
      expect(requestedLocale(new Headers({ "accept-language": header }))).toBeUndefined();
      expect(pickLocale(header)).toBe("en");
    }
    expect(requestedLocale(new Headers({ "accept-language": "fr, *;q=0.1" }))).toBe("en");
  });
});
