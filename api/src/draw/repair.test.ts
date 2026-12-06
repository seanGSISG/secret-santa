import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { draw, type ExclusionPair, type RandomSource } from "./assignment";
import { addMember, removeMember } from "./repair";
import { seededRandom } from "./testing";

/** A fresh source for each property case, so the cases see different sources. */
let caseCount = 0;
function nextSeededRandom(): RandomSource {
  caseCount += 1;
  return seededRandom(0x10ad0000 + caseCount * 0x9e37);
}

/**
 * A drawn exchange and one more member who is not in the draw: `drawn` is a
 * valid assignment of `ids`, `late` is the extra member, and `pairs` are the
 * rules among all of them, two-way and one-way. Dense pairs make the rare cases common:
 * a Santa and a person who are excluded, and no place in any chain.
 */
const drawnArb = fc
  .uniqueArray(fc.string({ minLength: 1, maxLength: 8 }), { minLength: 3, maxLength: 9 })
  .chain((all) => {
    const oneId = fc.constantFrom(...all);
    const pairArb = fc
      .record({ a: oneId, b: oneId, oneWay: fc.boolean() })
      .filter(({ a, b }) => a !== b);
    return fc.uniqueArray(pairArb, { maxLength: 14 }).map((pairs) => ({ all, pairs }));
  })
  .map(({ all, pairs }) => {
    const ids = all.slice(0, -1);
    const late = all.at(-1) ?? "";
    const among = pairs.filter(({ a, b }) => a !== late && b !== late);
    const result = draw(ids, among, nextSeededRandom());
    return { ids, late, pairs, drawn: result.ok ? result.assignment : undefined };
  })
  .filter((input) => input.drawn !== undefined)
  .map(({ ids, late, pairs, drawn }) => ({ ids, late, pairs, drawn: drawn ?? new Map() }));

/** Says whether the Santa may give to the person: not themselves, and no rule forbids it. */
function mayGive(pairs: readonly ExclusionPair[], santa: string, person: string): boolean {
  return (
    santa !== person &&
    !pairs.some(
      ({ a, b, oneWay }) =>
        (a === santa && b === person) || (!oneWay && a === person && b === santa),
    )
  );
}

/** Checks that everyone of `members` gives once and receives once, within the rules. */
function expectValid(
  assignment: ReadonlyMap<string, string>,
  members: readonly string[],
  pairs: readonly ExclusionPair[],
) {
  expect([...assignment.keys()].sort()).toEqual([...members].sort());
  expect([...assignment.values()].sort()).toEqual([...members].sort());
  for (const [santa, person] of assignment) {
    expect(mayGive(pairs, santa, person), `${santa} gives to ${person}`).toBe(true);
  }
}

/** The Santas of `before` who give to a different person in `after`, or are gone. */
function changedSantas(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
): string[] {
  return [...before].filter(([santa, person]) => after.get(santa) !== person).map(([s]) => s);
}

/** The Santa of a member. */
function santaOf(assignment: ReadonlyMap<string, string>, member: string): string {
  const pair = [...assignment].find(([, person]) => person === member);
  if (pair === undefined) throw new Error(`Nobody gives to "${member}".`);
  return pair[0];
}

/** A chain of members: each gives to the next, and the last gives to the first. */
function chain(...ids: string[]): Map<string, string> {
  return new Map(ids.map((id, index) => [id, ids[(index + 1) % ids.length] ?? id]));
}

describe("the repair module", () => {
  describe("input errors", () => {
    it.each([
      ["a member gives to themselves", new Map([["a", "a"]]), /gives to themselves: "a"/],
      ["a person is no Santa", new Map([["a", "b"]]), /receives but gives to nobody: "b"/],
      [
        "two Santas give to one member",
        new Map([
          ["a", "c"],
          ["b", "c"],
          ["c", "a"],
        ]),
        /Two members give to the same member: "c"/,
      ],
    ])("throws a clear Error when %s, in both operations", (_case, assignment, message) => {
      expect(() => removeMember(assignment, [], "a")).toThrow(message);
      expect(() => addMember(assignment, [], "z")).toThrow(message);
    });

    it("throws when the member to remove is not in the assignment", () => {
      expect(() => removeMember(chain("a", "b", "c"), [], "z")).toThrow(
        /The member to remove is not in the assignment: "z"/,
      );
    });

    it("throws when the member to add is in the assignment already", () => {
      expect(() => addMember(chain("a", "b", "c"), [], "b")).toThrow(
        /The member to add is in the assignment already: "b"/,
      );
    });
  });

  describe("removing a member", () => {
    it("gives the person of the removed member to their Santa, and changes nobody else", () => {
      const result = removeMember(chain("alice", "bob", "clara", "dave"), [], "bob");
      expect(result).toEqual({
        ok: true,
        assignment: chain("alice", "clara", "dave"),
        changed: ["alice"],
      });
    });

    it("moves the remaining member of a pair into another chain", () => {
      // alice and bob give to each other; clara → dave → erin → clara.
      const drawn = new Map([...chain("alice", "bob"), ...chain("clara", "dave", "erin")]);
      const result = removeMember(drawn, [], "bob", seededRandom(1));
      if (!result.ok) throw new Error("The repair must exist.");
      expectValid(result.assignment, ["alice", "clara", "dave", "erin"], []);
      // Alice and the one Santa who gives to Alice now changed. Nobody else did.
      const santa = santaOf(result.assignment, "alice");
      expect(result.changed).toEqual(["alice", santa]);
      expect(result.assignment.get("alice")).toBe(drawn.get(santa));
      expect(changedSantas(drawn, result.assignment).sort()).toEqual(["alice", "bob", santa]);
    });

    it("moves the Santa and the person into another chain when they are an exclusion pair", () => {
      // alice → bob → clara, and alice must not give to clara.
      const drawn = chain("alice", "bob", "clara", "dave", "erin");
      const pairs = [{ a: "alice", b: "clara" }];
      const result = removeMember(drawn, pairs, "bob", seededRandom(1));
      if (!result.ok) throw new Error("The repair must exist.");
      expectValid(result.assignment, ["alice", "clara", "dave", "erin"], pairs);
      expect(result.changed).toHaveLength(2);
      expect(result.changed[0]).toBe("alice");
    });

    it("respects a one-way rule in its direction only: Grandpa never gets Ryan, and Ryan may get Grandpa", () => {
      const rule = [{ a: "grandpa", b: "ryan", oneWay: true }];
      // grandpa → nana → ryan: without Nana, Grandpa would give to Ryan, so the two move.
      const blocked = removeMember(
        chain("grandpa", "nana", "ryan", "dave", "erin"),
        rule,
        "nana",
        seededRandom(1),
      );
      if (!blocked.ok) throw new Error("The repair must exist.");
      expectValid(blocked.assignment, ["grandpa", "ryan", "dave", "erin"], rule);
      expect(blocked.changed).toHaveLength(2);
      // ryan → nana → grandpa: without Nana, Ryan gives to Grandpa, and nobody else changes.
      const free = removeMember(chain("ryan", "nana", "grandpa", "dave", "erin"), rule, "nana");
      if (!free.ok) throw new Error("The repair must exist.");
      expect(free.assignment.get("ryan")).toBe("grandpa");
      expect(free.changed).toEqual(["ryan"]);
    });

    it("answers too-few when only one member would stay", () => {
      expect(removeMember(chain("alice", "bob"), [], "bob")).toEqual({
        ok: false,
        reason: { kind: "too-few" },
      });
    });

    it("answers no-repair when the exclusion pairs leave no place", () => {
      // After bob, alice must give to clara or the reverse: both are excluded.
      const drawn = chain("alice", "bob", "clara");
      expect(removeMember(drawn, [{ a: "alice", b: "clara" }], "bob")).toEqual({
        ok: false,
        reason: { kind: "no-repair" },
      });
    });

    it("follows the rule and keeps the assignment valid (thousands of random inputs)", () => {
      fc.assert(
        fc.property(drawnArb, fc.nat(), ({ ids, pairs, drawn }, pick) => {
          const member = ids[pick % ids.length] ?? "";
          const santa = santaOf(drawn, member);
          const person = drawn.get(member) ?? "";
          const before = new Map(drawn);
          const result = removeMember(drawn, pairs, member, nextSeededRandom());
          expect(drawn, "the input stays as it was").toEqual(before);

          if (ids.length === 2) {
            expect(result).toEqual({ ok: false, reason: { kind: "too-few" } });
            return;
          }
          // The places of rule 2, counted again without the module: the kept pairs
          // whose Santa may give to the person, and whose person the Santa may have.
          const places = [...drawn].filter(
            ([giver, receiver]) =>
              giver !== member &&
              receiver !== member &&
              mayGive(pairs, giver, person) &&
              mayGive(pairs, santa, receiver),
          );
          const direct = mayGive(pairs, santa, person);
          if (!direct && places.length === 0) {
            expect(result).toEqual({ ok: false, reason: { kind: "no-repair" } });
            return;
          }
          if (!result.ok) throw new Error("The repair must exist.");
          const rest = ids.filter((id) => id !== member);
          expectValid(result.assignment, rest, pairs);
          // `changed` names exactly the Santas who stay and give to another person.
          const changed = changedSantas(drawn, result.assignment).filter((id) => id !== member);
          expect([...result.changed].sort()).toEqual(changed.sort());
          if (direct) {
            expect(result.changed).toEqual([santa]);
            expect(result.assignment.get(santa)).toBe(person);
          } else {
            const opened = santaOf(result.assignment, person);
            expect(result.changed).toEqual([santa, opened]);
            expect(places).toContainEqual([opened, result.assignment.get(santa)]);
          }
        }),
        { numRuns: 3000 },
      );
    });
  });

  describe("adding a member", () => {
    it("puts the member into one chain: one Santa changes", () => {
      const drawn = chain("alice", "bob", "clara");
      const result = addMember(drawn, [], "dave", seededRandom(1));
      if (!result.ok) throw new Error("The repair must exist.");
      expectValid(result.assignment, ["alice", "bob", "clara", "dave"], []);
      const [santa = ""] = result.changed;
      expect(result.changed).toHaveLength(1);
      expect(result.assignment.get(santa)).toBe("dave");
      expect(result.assignment.get("dave")).toBe(drawn.get(santa));
    });

    it("respects the exclusion pairs of the new member", () => {
      // dave and alice must not draw each other. "alice gives to bob" has no place for him
      // (alice would give to dave), and "clara gives to alice" has none (dave would give to
      // alice). One place stays: between bob and clara.
      const drawn = chain("alice", "bob", "clara");
      const pairs = [{ a: "dave", b: "alice" }];
      for (let seed = 0; seed < 50; seed++) {
        const result = addMember(drawn, pairs, "dave", seededRandom(seed));
        if (!result.ok) throw new Error("The repair must exist.");
        expect(result.changed).toEqual(["bob"]);
        expect(result.assignment).toEqual(
          new Map([
            ["alice", "bob"],
            ["bob", "dave"],
            ["clara", "alice"],
            ["dave", "clara"],
          ]),
        );
      }
    });

    it("answers no-repair when the exclusion pairs leave no place", () => {
      const drawn = chain("alice", "bob");
      expect(addMember(drawn, [{ a: "clara", b: "alice" }], "clara")).toEqual({
        ok: false,
        reason: { kind: "no-repair" },
      });
    });

    it("changes exactly one Santa and keeps the assignment valid (thousands of random inputs)", () => {
      fc.assert(
        fc.property(drawnArb, ({ ids, late, pairs, drawn }) => {
          const before = new Map(drawn);
          const result = addMember(drawn, pairs, late, nextSeededRandom());
          expect(drawn, "the input stays as it was").toEqual(before);

          const places = [...drawn].filter(
            ([santa, person]) => mayGive(pairs, santa, late) && mayGive(pairs, late, person),
          );
          if (places.length === 0) {
            expect(result).toEqual({ ok: false, reason: { kind: "no-repair" } });
            return;
          }
          if (!result.ok) throw new Error("The repair must exist.");
          expectValid(result.assignment, [...ids, late], pairs);
          const [santa = ""] = result.changed;
          expect(result.changed).toHaveLength(1);
          expect(changedSantas(drawn, result.assignment)).toEqual([santa]);
          expect(result.assignment.get(santa)).toBe(late);
          expect(result.assignment.get(late)).toBe(drawn.get(santa));
        }),
        { numRuns: 3000 },
      );
    });

    it("gives the old assignment back when the member is removed again", () => {
      fc.assert(
        fc.property(drawnArb, ({ late, pairs, drawn }) => {
          const added = addMember(drawn, pairs, late, nextSeededRandom());
          fc.pre(added.ok);
          if (!added.ok) return;
          const removed = removeMember(added.assignment, pairs, late, nextSeededRandom());
          expect(removed).toEqual({ ok: true, assignment: drawn, changed: added.changed });
        }),
        { numRuns: 1000 },
      );
    });
  });

  describe("the random source", () => {
    it("spreads the new member evenly over the places of the chains", () => {
      // Six members without exclusions: six places, each with the same chance.
      const drawn = chain("a", "b", "c", "d", "e", "f");
      const random = seededRandom(20261205);
      const counts = new Map<string, number>();
      const runs = 6000;
      for (let run = 0; run < runs; run++) {
        const result = addMember(drawn, [], "late", random);
        if (!result.ok) throw new Error("The repair must exist.");
        const [santa = ""] = result.changed;
        counts.set(santa, (counts.get(santa) ?? 0) + 1);
      }
      expect([...counts.keys()].sort()).toEqual(["a", "b", "c", "d", "e", "f"]);
      for (const count of counts.values()) {
        // 1000 expected for each place; 5 standard deviations are about 145.
        expect(Math.abs(count - runs / 6)).toBeLessThan(150);
      }
    });

    it("repeats the same repair for the same input and the same source", () => {
      const drawn = chain("a", "b", "c", "d", "e", "f");
      expect(addMember(drawn, [], "late", seededRandom(7))).toEqual(
        addMember(drawn, [], "late", seededRandom(7)),
      );
    });
  });
});
