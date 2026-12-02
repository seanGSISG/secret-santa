import { describe, expect, it } from "vitest";
import { createUserLimiter } from "./user-limit";

describe("the limit of one person", () => {
  it("allows thirty requests in one minute and refuses the thirty-first with a wait", () => {
    const time = 1_000_000;
    const limiter = createUserLimiter(30, 60_000, () => time);
    for (let index = 0; index < 30; index += 1) {
      expect(limiter.check("alice")).toEqual({ allowed: true, retryAfterSeconds: 0 });
    }
    const refused = limiter.check("alice");
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("lets the person back in when the oldest request leaves the window", () => {
    let time = 1_000_000;
    const limiter = createUserLimiter(2, 60_000, () => time);
    expect(limiter.check("alice").allowed).toBe(true);
    time += 30_000;
    expect(limiter.check("alice").allowed).toBe(true);
    expect(limiter.check("alice").allowed).toBe(false);
    // The first request is now 61 seconds old: only one is left in the window.
    time += 31_000;
    expect(limiter.check("alice").allowed).toBe(true);
  });

  it("records only a request that is allowed, so a block ends with the oldest allowed request", () => {
    let time = 1_000_000;
    const limiter = createUserLimiter(1, 60_000, () => time);
    expect(limiter.check("alice").allowed).toBe(true);
    time += 10_000;
    expect(limiter.check("alice").retryAfterSeconds).toBe(50);
    time += 10_000;
    expect(limiter.check("alice").retryAfterSeconds).toBe(40);
  });

  it("counts each person apart and keeps the map small", () => {
    const time = 1_000_000;
    const limiter = createUserLimiter(1, 60_000, () => time);
    expect(limiter.check("alice").allowed).toBe(true);
    expect(limiter.check("bob").allowed).toBe(true);
    expect(limiter.size()).toBe(2);
  });
});
