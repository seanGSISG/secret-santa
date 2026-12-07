import { describe, expect, it } from "vitest";
import { pickLocale } from "./index";

describe("pickLocale", () => {
  it("falls back to English without a language that the app speaks", () => {
    expect(pickLocale([])).toBe("en");
    expect(pickLocale(["fr-FR", "es"])).toBe("en");
  });

  it("reads the primary subtag of each language, in order", () => {
    expect(pickLocale(["en-GB"])).toBe("en");
    expect(pickLocale(["fr-FR", "EN-us"])).toBe("en");
    expect(pickLocale(["de-AT"])).toBe("de");
    expect(pickLocale(["fr-FR", "DE-ch", "en"])).toBe("de");
    expect(pickLocale(["en-GB", "de-DE"])).toBe("en");
  });
});
