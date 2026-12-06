import { afterEach, describe, expect, it, vi } from "vitest";
import { afterResponse, afterResponseSettled, failureOf } from "./after-response";

describe("afterResponse", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("runs the work later, and the settle waits for it", async () => {
    let done = false;
    afterResponse("a test", async () => {
      done = true;
    });
    expect(done).toBe(false);
    await afterResponseSettled();
    expect(done).toBe(true);
  });

  it("logs the name, the code, and the status of a failure, never its message", async () => {
    const lines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    const secret = "bob@family.example";
    afterResponse("the mail of a new note", async () => {
      throw Object.assign(new Error(`550 no mailbox ${secret}`), {
        code: "EENVELOPE",
        responseCode: 550,
      });
    });
    afterResponse("the mail of a new note", async () => {
      throw new Error(`fetch failed for ${secret}`, { cause: { code: "ETIMEDOUT" } });
    });
    await afterResponseSettled();
    expect(lines).toEqual([
      "the mail of a new note failed (Error, EENVELOPE, status 550)",
      "the mail of a new note failed (Error, ETIMEDOUT)",
    ]);
    expect(failureOf("a string with bob@family.example")).toBe("unknown");
  });
});
