import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canDraw, draw, type ExclusionPair, type RandomSource } from "./assignment";
import { seededRandom } from "./testing";

/** A fresh source for each property case, so the cases see different sources. */
let caseCount = 0;
function nextSeededRandom(): RandomSource {
  caseCount += 1;
  return seededRandom(0x5eed0000 + caseCount * 0x9e37);
}

/** Distinct member ids. */
const membersArb = (maxLength: number) =>
  fc.uniqueArray(fc.string({ minLength: 1, maxLength: 16 }), {
    minLength: 2,
    maxLength,
  });

/** Random draw input: members and rules drawn from them, two-way and one-way. */
const inputArb = (maxMembers: number) =>
  membersArb(maxMembers).chain((ids) => {
    const oneId = fc.constantFrom(...ids);
    const pairArb = fc
      .record({ a: oneId, b: oneId, oneWay: fc.boolean() })
      .filter(({ a, b }) => a !== b);
    return fc.uniqueArray(pairArb, { maxLength: 12 }).map((pairs) => ({ ids, pairs }));
  });

/** Every permutation of `ids`. Only for the small inputs of the oracle. */
function allPermutations(ids: readonly string[]): string[][] {
  if (ids.length <= 1) {
    return [[...ids]];
  }
  const results: string[][] = [];
  ids.forEach((first, index) => {
    const rest = ids.filter((_, i) => i !== index);
    for (const tail of allPermutations(rest)) {
      results.push([first, ...tail]);
    }
  });
  return results;
}

/** The rules as a map from a Santa to the members that the Santa may not draw. */
function forbiddenOf(pairs: readonly ExclusionPair[]): ReadonlyMap<string, ReadonlySet<string>> {
  const forbidden = new Map<string, Set<string>>();
  for (const { a, b, oneWay } of pairs) {
    let forA = forbidden.get(a);
    if (forA === undefined) {
      forA = new Set<string>();
      forbidden.set(a, forA);
    }
    forA.add(b);
    if (oneWay) continue;
    let forB = forbidden.get(b);
    if (forB === undefined) {
      forB = new Set<string>();
      forbidden.set(b, forB);
    }
    forB.add(a);
  }
  return forbidden;
}

/**
 * The valid assignments by brute force: the permutations of `ids` where
 * position i is the recipient of ids[i], nobody has themselves, and no
 * exclusion pair is an assignment.
 */
function validAssignments(ids: readonly string[], pairs: readonly ExclusionPair[]): string[][] {
  const forbidden = forbiddenOf(pairs);
  return allPermutations(ids).filter((permutation) =>
    ids.every((santa, index) => {
      const recipient = permutation[index] ?? "";
      return recipient !== santa && !(forbidden.get(santa)?.has(recipient) ?? false);
    }),
  );
}

/** The list with each one element left out, once per element. */
function dropEachOne<T>(items: readonly T[]): T[][] {
  return items.map((_, index) => items.filter((_, i) => i !== index));
}

/** A canonical key for an assignment: the recipients in the order of the ids. */
function keyOf(assignment: ReadonlyMap<string, string>, ids: readonly string[]): string {
  return ids.map((id) => assignment.get(id) ?? "?").join(",");
}

describe("the draw module", () => {
  describe("input errors", () => {
    it.each([
      ["two members have the same id", ["a", "a"], [] satisfies ExclusionPair[]],
      ["an exclusion names an unknown member", ["a", "b"], [{ a: "a", b: "c" }]],
      ["a pair has two equal ids", ["a", "b"], [{ a: "a", b: "a" }]],
    ])("throws a clear Error when %s, in canDraw and in draw", (_case, members, exclusions) => {
      expect(() => canDraw(members, exclusions)).toThrow(/id|member/);
      expect(() => draw(members, exclusions)).toThrow(/id|member/);
    });

    it("says which member is unknown and which id repeats", () => {
      expect(() => canDraw(["a", "b"], [{ a: "a", b: "c" }])).toThrow(
        /An exclusion names a member who is not in the list: "c"/,
      );
      expect(() => canDraw(["a", "a"], [])).toThrow(/Two members have the same id: "a"/);
      expect(() => canDraw(["a", "b"], [{ a: "b", b: "b" }])).toThrow(
        /An exclusion pair has two equal ids: "b"/,
      );
    });
  });

  describe("the answer when no assignment exists", () => {
    it("answers too-few when fewer than two members take part", () => {
      expect(canDraw([], [])).toEqual({ ok: false, reason: { kind: "too-few" } });
      expect(canDraw(["alice"], [])).toEqual({ ok: false, reason: { kind: "too-few" } });
      expect(draw(["alice"], [])).toEqual({ ok: false, reason: { kind: "too-few" } });
    });

    it("answers no-recipient for a member who is excluded with all the others", () => {
      // With unordered exclusions, a member excluded with everyone also has no
      // possible Santa: the empty row and the empty column are the same
      // condition, so one reason covers both directions.
      const members = ["a", "b", "c", "d"];
      const pairs = [
        { a: "a", b: "b" },
        { a: "a", b: "c" },
        { a: "a", b: "d" },
      ];
      expect(canDraw(members, pairs)).toEqual({
        ok: false,
        reason: { kind: "no-recipient", members: ["a"] },
      });
    });

    it("answers no-recipient for both members of an excluded pair of two", () => {
      expect(canDraw(["a", "b"], [{ a: "a", b: "b" }])).toEqual({
        ok: false,
        reason: { kind: "no-recipient", members: ["a", "b"] },
      });
    });

    it("names only members who are excluded with all the other members", () => {
      fc.assert(
        fc.property(inputArb(9), ({ ids, pairs }) => {
          const result = canDraw(ids, pairs);
          if (result.ok || result.reason.kind !== "no-recipient") {
            return;
          }
          for (const member of result.reason.members) {
            for (const other of ids) {
              if (other === member) {
                continue;
              }
              const excluded = pairs.some(
                ({ a, b }) => (a === member && b === other) || (b === member && a === other),
              );
              expect(excluded).toBe(true);
            }
          }
        }),
        { numRuns: 2000 },
      );
    });

    it("answers exclusions with pairs that block the draw together, and unblock it one by one", () => {
      // Three members in a triangle: no member is excluded with everyone, but
      // no assignment exists, and all three pairs are needed to block it.
      const members = ["a", "b", "c", "d"];
      const pairs = [
        { a: "a", b: "b" },
        { a: "b", b: "c" },
        { a: "a", b: "c" },
      ];
      const result = canDraw(members, pairs);
      expect(result).toEqual({
        ok: false,
        reason: {
          kind: "exclusions",
          pairs: pairs.map((pair) => ({ ...pair, oneWay: false })),
          members: ["a", "b", "c"],
        },
      });
      // The whole list blocks the draw.
      expect(canDraw(members, pairs).ok).toBe(false);
      // Removing any one pair unblocks it.
      for (const reduced of dropEachOne(pairs)) {
        expect(canDraw(members, reduced).ok).toBe(true);
      }
    });

    it("names one-way rules with their direction, and leaves out a one-way rule that a two-way pair covers", () => {
      // Nobody may give to Ryan: each rule alone leaves him a Santa.
      const members = ["grandpa", "nana", "ryan"];
      const rules = [
        { a: "grandpa", b: "ryan", oneWay: true },
        { a: "nana", b: "ryan", oneWay: true },
      ];
      expect(canDraw(members, rules)).toEqual({
        ok: false,
        reason: { kind: "exclusions", pairs: rules, members },
      });
      for (const reduced of dropEachOne(rules)) {
        expect(canDraw(members, reduced).ok).toBe(true);
      }
      // A two-way pair says all that a one-way rule of the same two members says.
      const triangle = [
        { a: "a", b: "b", oneWay: false },
        { a: "b", b: "c", oneWay: false },
        { a: "a", b: "c", oneWay: false },
      ];
      const covered = [{ a: "b", b: "a", oneWay: true }, ...triangle];
      const result = canDraw(["a", "b", "c", "d"], covered);
      expect(!result.ok && result.reason.kind === "exclusions" && result.reason.pairs).toEqual(
        triangle,
      );
    });

    it("keeps that property over thousands of random inputs", () => {
      fc.assert(
        fc.property(inputArb(9), ({ ids, pairs }) => {
          const result = canDraw(ids, pairs);
          if (result.ok || result.reason.kind !== "exclusions") {
            return;
          }
          const blocking = result.reason.pairs;
          expect(canDraw(ids, blocking).ok).toBe(false);
          for (const reduced of dropEachOne(blocking)) {
            expect(canDraw(ids, reduced).ok).toBe(true);
          }
        }),
        { numRuns: 2000 },
      );
    });

    it("agrees with a brute-force check of every permutation (2 to 7 members)", () => {
      fc.assert(
        fc.property(inputArb(7), ({ ids, pairs }) => {
          const possible = validAssignments(ids, pairs).length > 0;
          expect(canDraw(ids, pairs).ok).toBe(possible);
          expect(draw(ids, pairs, nextSeededRandom()).ok).toBe(possible);
        }),
        { numRuns: 2000 },
      );
    });

    it("answers search-exhausted only from draw, when a valid assignment is too rare for shuffles", () => {
      // 20 members where only the pairs of neighbours are allowed: exactly one
      // valid assignment exists (a→b, b→a, c→d, d→c, ...), so a shuffle finds
      // it with a chance of 1 in 20!, far beyond 100,000 attempts.
      const ids = Array.from({ length: 20 }, (_, index) => `m${index}`);
      const exclusions: ExclusionPair[] = [];
      for (let u = 0; u < ids.length; u++) {
        for (let v = u + 2; v < ids.length; v++) {
          exclusions.push({ a: `m${u}`, b: `m${v}` });
        }
      }
      expect(canDraw(ids, exclusions)).toEqual({ ok: true });
      expect(draw(ids, exclusions, seededRandom(4))).toEqual({
        ok: false,
        reason: { kind: "search-exhausted" },
      });
    });
  });

  describe("the assignment", () => {
    it("draws a small exchange", () => {
      const result = draw(["alice", "bob", "clara", "dave"], [{ a: "alice", b: "bob" }]);
      expect(result.ok).toBe(true);
      if (!result.ok) {
        return;
      }
      expect(result.assignment.size).toBe(4);
      expect(result.assignment.get("alice")).not.toBe("alice");
      expect(result.assignment.get("alice")).not.toBe("bob");
    });

    it("lets a one-way rule block its Santa only: Grandpa never draws Ryan, and Ryan may draw Grandpa", () => {
      const members = ["grandpa", "nana", "ryan"];
      const rule = [{ a: "grandpa", b: "ryan", oneWay: true }];
      const personOf = (santa: string) => {
        const people = new Set<string>();
        for (let seed = 0; seed < 50; seed++) {
          const result = draw(members, rule, seededRandom(seed));
          if (result.ok) people.add(result.assignment.get(santa) ?? "");
        }
        return [...people].sort();
      };
      expect(personOf("grandpa")).toEqual(["nana"]);
      expect(personOf("ryan")).toContain("grandpa");
      // The same pair both ways leaves Ryan only Nana.
      expect(draw(members, [{ a: "grandpa", b: "ryan" }]).ok).toBe(false);
    });

    it("gives everyone exactly one person: never themselves, never an excluded pair (thousands of random inputs)", () => {
      fc.assert(
        fc.property(inputArb(9), ({ ids, pairs }) => {
          const result = draw(ids, pairs, nextSeededRandom());
          if (!result.ok) {
            return;
          }
          const { assignment } = result;
          expect(assignment.size).toBe(ids.length);
          const recipients = new Set<string>();
          for (const [santa, recipient] of assignment) {
            expect(ids).toContain(santa);
            expect(ids).toContain(recipient);
            expect(recipient).not.toBe(santa);
            recipients.add(recipient);
            for (const { a, b, oneWay } of pairs) {
              if (a === santa) {
                expect(recipient).not.toBe(b);
              }
              if (b === santa && !oneWay) {
                expect(recipient).not.toBe(a);
              }
            }
          }
          expect(recipients.size).toBe(ids.length);
        }),
        { numRuns: 2000 },
      );
    });
  });

  describe("the pins", () => {
    const members = ["grandpa", "nana", "ryan", "maya", "leo"];

    it("keeps every pinned pair and stays valid, with and without rules (thousands of random inputs)", () => {
      fc.assert(
        fc.property(inputArb(8), fc.integer({ min: 0, max: 8 }), ({ ids, pairs }, count) => {
          // The pins are pairs of a first draw, so a draw that keeps them exists.
          const first = draw(ids, pairs, nextSeededRandom());
          if (!first.ok) return;
          const pins = [...first.assignment]
            .slice(0, count)
            .map(([santa, recipient]) => ({ santa, recipient }));
          const result = draw(ids, pairs, nextSeededRandom(), pins);
          if (!result.ok) throw new Error("A draw that keeps the pins exists.");
          for (const { santa, recipient } of pins) {
            expect(result.assignment.get(santa)).toBe(recipient);
          }
          // A valid draw: everyone gives once and receives once, within the rules.
          const forbidden = forbiddenOf(pairs);
          expect([...result.assignment.keys()].sort()).toEqual([...ids].sort());
          expect([...result.assignment.values()].sort()).toEqual([...ids].sort());
          for (const [santa, recipient] of result.assignment) {
            expect(recipient).not.toBe(santa);
            expect(forbidden.get(santa)?.has(recipient) ?? false).toBe(false);
          }
        }),
        { numRuns: 1000 },
      );
    });

    it("spreads the draws evenly over the assignments that keep the pins", () => {
      const pins = [{ santa: "grandpa", recipient: "nana" }];
      const expected = validAssignments(members, []).filter((one) => one[0] === "nana");
      const counts = new Map<string, number>();
      const random = seededRandom(7);
      const runs = expected.length * 400;
      for (let run = 0; run < runs; run++) {
        const result = draw(members, [], random, pins);
        if (!result.ok) throw new Error("The draw must exist.");
        const key = keyOf(result.assignment, members);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      expect([...counts.keys()].sort()).toEqual(expected.map((one) => one.join(",")).sort());
      for (const count of counts.values()) {
        expect(count).toBeGreaterThan(300);
        expect(count).toBeLessThan(500);
      }
    });

    it("gives back exactly the pinned assignment when every pair is pinned", () => {
      const chain = members.map((santa, index) => ({
        santa,
        recipient: members[(index + 1) % members.length] ?? santa,
      }));
      const result = draw(members, [], seededRandom(1), chain);
      expect(result.ok && [...result.assignment]).toEqual(
        chain.map(({ santa, recipient }) => [santa, recipient]),
      );
    });

    it("names pins that block the draw together, and unblock it one by one", () => {
      // Ryan and Maya must not draw each other. The three pins give Leo, Grandpa, and Nana a
      // Santa, so only Ryan and Maya are left for each other.
      const rules = [{ a: "ryan", b: "maya" }];
      const pins = [
        { santa: "grandpa", recipient: "leo" },
        { santa: "nana", recipient: "grandpa" },
        { santa: "leo", recipient: "nana" },
      ];
      const result = draw(members, rules, seededRandom(1), pins);
      if (result.ok || result.reason.kind !== "pins") throw new Error("The pins must block.");
      const blocking = result.reason.pins;
      expect(blocking.length).toBeGreaterThan(0);
      for (const pin of blocking) expect(pins).toContainEqual(pin);
      // The named pins block the draw without the others, and any one less unblocks it.
      expect(draw(members, rules, seededRandom(1), blocking).ok).toBe(false);
      for (const reduced of dropEachOne(blocking)) {
        expect(draw(members, rules, seededRandom(1), reduced).ok).toBe(true);
      }
      // Without the rule the same pins leave a draw.
      expect(draw(members, [], seededRandom(1), pins).ok).toBe(true);
    });

    it("names a pin that a rule forbids, and a pin of a member to themselves", () => {
      const forbidden = { santa: "grandpa", recipient: "ryan" };
      const rule = [{ a: "grandpa", b: "ryan", oneWay: true }];
      expect(draw(members, rule, seededRandom(1), [forbidden])).toEqual({
        ok: false,
        reason: { kind: "pins", pins: [forbidden] },
      });
      const self = { santa: "nana", recipient: "nana" };
      expect(draw(members, [], seededRandom(1), [self])).toEqual({
        ok: false,
        reason: { kind: "pins", pins: [self] },
      });
    });

    it("throws for a pin of an unknown member, and for two pins of one Santa or one recipient", () => {
      const pin = (santa: string, recipient: string) => () =>
        draw(members, [], seededRandom(1), [
          { santa: "grandpa", recipient: "nana" },
          { santa, recipient },
        ]);
      expect(pin("zoe", "ryan")).toThrow('A pin names a member who is not in the list: "zoe".');
      expect(pin("grandpa", "ryan")).toThrow('Two pins name the same member: "grandpa".');
      expect(pin("ryan", "nana")).toThrow('Two pins name the same member: "nana".');
    });

    it("draws exactly when the pins leave 18 members or fewer, however rare the valid draws are", () => {
      // 24 members. The first 12 are pinned in a ring. Among the other 12 only neighbours may
      // draw each other, so one completion exists: a shuffle would find it once in 12! tries.
      const ids = Array.from({ length: 24 }, (_, index) => `m${index}`);
      const pins = ids.slice(0, 12).map((santa, index) => ({
        santa,
        recipient: `m${(index + 1) % 12}`,
      }));
      const rules: ExclusionPair[] = [];
      for (let u = 12; u < 24; u++) {
        for (let v = u + 1; v < 24; v++) {
          if (!(u % 2 === 0 && v === u + 1)) rules.push({ a: `m${u}`, b: `m${v}` });
        }
      }
      const result = draw(ids, rules, seededRandom(5), pins);
      if (!result.ok) throw new Error("The draw must exist.");
      for (const { santa, recipient } of pins) expect(result.assignment.get(santa)).toBe(recipient);
      for (let u = 12; u < 24; u += 2) {
        expect(result.assignment.get(`m${u}`)).toBe(`m${u + 1}`);
        expect(result.assignment.get(`m${u + 1}`)).toBe(`m${u}`);
      }
      expect([...result.assignment.keys()]).toEqual(ids);
    });

    it("keeps the pins when more than 18 members are left, where the sampler shuffles", () => {
      const ids = Array.from({ length: 24 }, (_, index) => `m${index}`);
      const pins = [
        { santa: "m0", recipient: "m5" },
        { santa: "m5", recipient: "m0" },
        { santa: "m7", recipient: "m23" },
      ];
      const result = draw(ids, [{ a: "m1", b: "m2" }], seededRandom(3), pins);
      if (!result.ok) throw new Error("The draw must exist.");
      for (const { santa, recipient } of pins) expect(result.assignment.get(santa)).toBe(recipient);
      expect(new Set(result.assignment.values()).size).toBe(ids.length);
      for (const [santa, recipient] of result.assignment) expect(recipient).not.toBe(santa);
      expect(result.assignment.get("m1")).not.toBe("m2");
    });
  });

  describe("the random source", () => {
    it("spreads the draws evenly over the 9 assignments of 4 members without exclusions", () => {
      const ids = ["a", "b", "c", "d"];
      const valid = validAssignments(ids, []);
      expect(valid.length).toBe(9);
      const counts = new Map<string, number>();
      const random = seededRandom(20261203);
      for (let i = 0; i < 40_000; i++) {
        const result = draw(ids, [], random);
        if (!result.ok) {
          throw new Error("the draw failed on 4 members without exclusions");
        }
        const key = keyOf(result.assignment, ids);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      // 40,000 draws over 9 assignments: the expected count per assignment is
      // 4,444 and the standard deviation is 63. The bound is 6 deviations: the
      // normal approximation puts one cell outside at about 2e-9, and all 9
      // cells at about 2e-8. The source is seeded, so the run is also
      // deterministic: the bound cannot fail by chance.
      const mean = 40_000 / 9;
      const deviation = Math.sqrt(mean * (1 - 1 / 9));
      expect(counts.size).toBe(9);
      for (const permutation of valid) {
        const count = counts.get(permutation.join(",")) ?? 0;
        expect(count).toBeGreaterThan(mean - 6 * deviation);
        expect(count).toBeLessThan(mean + 6 * deviation);
      }
    });

    it("spreads the draws evenly over the assignments of 5 members with one exclusion", () => {
      const ids = ["a", "b", "c", "d", "e"];
      const pairs = [{ a: "a", b: "b" }];
      const valid = validAssignments(ids, pairs);
      // The brief of the ticket says 40, but the brute-force count is 24: with
      // one unordered pair among 5 members, 44 derangements lose 11 that give
      // a→b, 11 that give b→a, and gain 2 back where both happen. Reported.
      expect(valid.length).toBe(24);
      const counts = new Map<string, number>();
      const random = seededRandom(20261204);
      for (let i = 0; i < 40_000; i++) {
        const result = draw(ids, pairs, random);
        if (!result.ok) {
          throw new Error("the draw failed on 5 members with one exclusion");
        }
        const key = keyOf(result.assignment, ids);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      // Same bound as above: 6 deviations around the mean of 40,000 / 24.
      const mean = 40_000 / 24;
      const deviation = Math.sqrt(mean * (1 - 1 / 24));
      expect(counts.size).toBe(24);
      for (const permutation of valid) {
        const count = counts.get(permutation.join(",")) ?? 0;
        expect(count).toBeGreaterThan(mean - 6 * deviation);
        expect(count).toBeLessThan(mean + 6 * deviation);
      }
    });

    it("never calls Math.random: the default source is cryptographic", () => {
      const original = Math.random;
      Math.random = () => {
        throw new Error("Math.random was called");
      };
      try {
        for (let i = 0; i < 5; i++) {
          const result = draw(["a", "b", "c", "d", "e"], []);
          expect(result.ok).toBe(true);
        }
      } finally {
        Math.random = original;
      }
    });

    it("gives different assignments across 200 draws with the default source", () => {
      const ids = Array.from({ length: 12 }, (_, index) => `m${index}`);
      const seen = new Set<string>();
      for (let i = 0; i < 200; i++) {
        const result = draw(ids, []);
        if (!result.ok) {
          throw new Error("the draw failed on 12 members without exclusions");
        }
        seen.add(keyOf(result.assignment, ids));
      }
      // 12 members without exclusions have 176,214,841 valid assignments (the
      // derangements of 12), so among 200 draws a repeated assignment is
      // expected C(200,2) / 1.76e8 = 0.0001 times. Allowing two repeats keeps
      // the failure chance far below one in a million.
      expect(seen.size).toBeGreaterThanOrEqual(198);
    });

    it("repeats the same assignment for the same input and the same source", () => {
      const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];
      const pairs = [
        { a: "a", b: "b" },
        { a: "c", b: "d" },
      ];
      const first = draw(ids, pairs, seededRandom(7));
      const second = draw(ids, pairs, seededRandom(7));
      const third = draw(ids, pairs, seededRandom(8));
      expect(second).toEqual(first);
      expect(third).not.toEqual(first);
    });
  });

  describe("speed", () => {
    it("draws 18 members in under 50 ms", () => {
      const ids = Array.from({ length: 18 }, (_, index) => `m${index}`);
      const random = seededRandom(1);
      draw(ids, [], random); // one warm-up run for the engine
      const start = performance.now();
      const result = draw(ids, [], random);
      const elapsed = performance.now() - start;
      expect(result.ok).toBe(true);
      expect(elapsed).toBeLessThan(50);
    });

    it("checks 200 members in under 50 ms", () => {
      const ids = Array.from({ length: 200 }, (_, index) => `m${index}`);
      // 800 exclusion pairs from a seeded source: a heavy input for a family.
      const pick = seededRandom(2);
      const exclusions: ExclusionPair[] = [];
      while (exclusions.length < 800) {
        const a = pick(200);
        const b = pick(200);
        if (a !== b) {
          exclusions.push({ a: `m${a}`, b: `m${b}` });
        }
      }
      const start = performance.now();
      const result = canDraw(ids, exclusions);
      const elapsed = performance.now() - start;
      expect(result.ok).toBe(true);
      expect(elapsed).toBeLessThan(50);
    });
  });
});
