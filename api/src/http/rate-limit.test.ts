import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rate-limit";

/** A clock that the test sets by hand, in seconds. */
const clock = () => {
  let now = 0;
  return {
    limiter: createRateLimiter(() => now),
    at: (seconds: number) => (now = seconds * 1000),
  };
};

const ask = (email: string, ip: string) => ({ email, ip });

describe("the rate limiter of the sign-in link", () => {
  it("refuses the sixth request and reports the true wait, then allows again after the window", () => {
    const { limiter, at } = clock();

    for (const seconds of [0, 800, 810, 820, 830]) {
      at(seconds);
      expect(
        limiter.check(ask("flood@family.example", "203.0.113.7")).allowed,
        `at ${seconds}s`,
      ).toBe(true);
    }

    at(840);
    const refused = limiter.check(ask("flood@family.example", "203.0.113.9"));
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterSeconds).toBe(60);

    at(900);
    expect(limiter.check(ask("flood@family.example", "203.0.113.9")).allowed).toBe(true);
  });

  it("keeps the map small: 10,000 refused requests with new addresses add no key", () => {
    const { limiter } = clock();

    // The first five requests of one address fill its list; every later request has a new
    // network and is refused, and a refused request stores nothing.
    for (let i = 0; i < 10_000; i += 1) {
      limiter.check(ask("flood@family.example", `203.0.113.${i}`));
    }

    expect(limiter.size()).toBeLessThan(100);
  });

  it("refuses the 101st request of one hour in total, whatever the address", () => {
    const { limiter } = clock();

    for (let i = 0; i < 100; i += 1) {
      expect(limiter.check(ask(`person${i}@family.example`, `198.51.100.${i % 250}`)).allowed).toBe(
        true,
      );
    }

    const refused = limiter.check(ask("onemore@family.example", "203.0.113.99"));
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(refused.retryAfterSeconds).toBeLessThanOrEqual(3600);
  });

  it("allows 50 requests from one network in 15 minutes and refuses the 51st", () => {
    const { limiter, at } = clock();

    for (let i = 0; i < 50; i += 1) {
      expect(limiter.check(ask(`person${i}@family.example`, "203.0.113.7")).allowed).toBe(true);
    }

    const refused = limiter.check(ask("onemore@family.example", "203.0.113.7"));
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterSeconds).toBeLessThanOrEqual(15 * 60);

    at(15 * 60 + 1);
    expect(limiter.check(ask("late@family.example", "203.0.113.7")).allowed).toBe(true);
  });

  it("limits a known address exactly as much as an unknown address", () => {
    const { limiter } = clock();

    for (let i = 0; i < 5; i += 1) {
      expect(limiter.check(ask("member@family.example", `198.51.100.${i}`)).allowed).toBe(true);
      expect(limiter.check(ask("ghost@nowhere.example", `203.0.113.${i}`)).allowed).toBe(true);
    }

    const known = limiter.check(ask("member@family.example", "198.51.100.250"));
    const unknown = limiter.check(ask("ghost@nowhere.example", "203.0.113.250"));
    expect(known.allowed).toBe(false);
    expect(unknown.allowed).toBe(false);
    expect(known.retryAfterSeconds).toBe(unknown.retryAfterSeconds);
  });

  it("gives one shared key to a network address longer than 64 characters", () => {
    const { limiter } = clock();
    const long = "2".repeat(65);

    for (let i = 0; i < 50; i += 1) {
      expect(limiter.check(ask(`person${i}@family.example`, long)).allowed).toBe(true);
    }
    expect(limiter.check(ask("onemore@family.example", `3${"0".repeat(70)}`)).allowed).toBe(false);
  });
});
