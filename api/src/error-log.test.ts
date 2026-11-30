import { describe, expect, it } from "vitest";
import { formatErrorForLog } from "./error-log";

describe("the log of an error", () => {
  it("prints no parameter of a statement", () => {
    const error = new Error(
      'pglite: insert into "profiles" ("display_name") values ($1) params: ["marker-value-123"]',
    );

    const log = formatErrorForLog(error);

    expect(log.includes("marker-value-123")).toBe(false);
    expect(log.includes("params")).toBe(false);
    expect(log).toContain('insert into "profiles"');
  });

  it("keeps the name of the error and at most five lines of the stack", () => {
    const log = formatErrorForLog(new Error("the mail transport is closed"));

    expect(log.startsWith("Error: the mail transport is closed")).toBe(true);
    expect(log.split("\n").length).toBeLessThanOrEqual(6);
  });

  it("prints a value that is not an error as text", () => {
    expect(formatErrorForLog("strange value")).toBe("strange value");
  });
});
