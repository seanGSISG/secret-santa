/**
 * The two changes after the draw, as one pure module next to the draw: no
 * database, no API, no clock. It works with member ids only.
 *
 * Both changes keep the assignment valid (everyone gives once and receives
 * once, nobody has themselves, no rule is broken: a two-way exclusion pair in
 * neither direction, a one-way rule from its Santa to its person) without a
 * new draw. One rule does both. A change leaves one Santa without a person
 * (the giver) and one person without a Santa (the receiver):
 *
 * 1. When the giver may give to the receiver, the giver gives to the receiver.
 *    Nobody else changes.
 * 2. When not (the two are the same member, or a rule forbids it), the two
 *    move into another chain: one kept pair "Santa gives to person" opens, the
 *    Santa gives to the receiver, and the giver gives to the person. The pair
 *    is picked uniformly among the kept pairs that allow it.
 * 3. When no kept pair allows it, no repair exists: the exchange needs a new
 *    draw.
 *
 * @example
 * // alice → bob → clara → alice
 * const drawn = new Map([["alice", "bob"], ["bob", "clara"], ["clara", "alice"]]);
 * const removed = removeMember(drawn, [], "bob");
 * if (removed.ok) removed.assignment.get("alice"); // "clara"; removed.changed is ["alice"]
 * const added = addMember(drawn, [], "dave");
 * if (added.ok) added.changed; // the one Santa who gives to dave now
 */
import { type ExclusionPair, type RandomSource, secureRandom } from "./assignment";

/** Why a change after the draw is impossible. */
export type RepairReason =
  /** Only from `removeMember`: fewer than two members would stay. */
  | { readonly kind: "too-few" }
  /** The exclusion pairs leave no place in a chain. Only a new draw can help. */
  | { readonly kind: "no-repair" };

/**
 * The answer of a change after the draw. `assignment` is the complete new
 * assignment. `changed` names the Santas of the old assignment who give to a
 * different person now; a member who joined is not in the list.
 */
export type RepairResult =
  | { ok: true; assignment: ReadonlyMap<string, string>; changed: readonly string[] }
  | { ok: false; reason: RepairReason };

/**
 * Takes one member out of the assignment. The Santa of the member gives to
 * the person of the member. When these two are one member (the pair gave to
 * each other) or an exclusion pair, they move into another chain, and a second
 * Santa changes. Exclusion pairs that name other ids have no effect. Throws an
 * Error with a clear message on wrong input.
 *
 * @example
 * const result = removeMember(drawn, exclusions, "bob");
 * if (result.ok) save(result.assignment, result.changed);
 */
export function removeMember(
  assignment: ReadonlyMap<string, string>,
  exclusions: readonly ExclusionPair[],
  member: string,
  random: RandomSource = secureRandom,
): RepairResult {
  checkAssignment(assignment);
  const person = assignment.get(member);
  if (person === undefined) {
    throw new Error(`The member to remove is not in the assignment: "${member}".`);
  }
  if (assignment.size <= 2) {
    return { ok: false, reason: { kind: "too-few" } };
  }
  let santa = person;
  const kept = new Map<string, string>();
  for (const [giver, receiver] of assignment) {
    if (receiver === member) {
      santa = giver;
    } else if (giver !== member) {
      kept.set(giver, receiver);
    }
  }
  const opened = close(kept, exclusions, santa, person, random);
  if (opened === undefined) {
    return { ok: false, reason: { kind: "no-repair" } };
  }
  return { ok: true, assignment: kept, changed: opened === santa ? [santa] : [santa, opened] };
}

/**
 * Puts one new member into the assignment: into one chain, between a Santa
 * and the person of that Santa. Exactly one Santa of the old assignment
 * changes: they give to the new member, and the new member gives to their old
 * person. Exclusion pairs that name other ids have no effect. Throws an Error
 * with a clear message on wrong input.
 *
 * @example
 * const result = addMember(drawn, exclusions, "dave");
 * if (result.ok) result.assignment.get("dave"); // the old person of result.changed[0]
 */
export function addMember(
  assignment: ReadonlyMap<string, string>,
  exclusions: readonly ExclusionPair[],
  member: string,
  random: RandomSource = secureRandom,
): RepairResult {
  checkAssignment(assignment);
  if (assignment.has(member)) {
    throw new Error(`The member to add is in the assignment already: "${member}".`);
  }
  const kept = new Map(assignment);
  const opened = close(kept, exclusions, member, member, random);
  if (opened === undefined) {
    return { ok: false, reason: { kind: "no-repair" } };
  }
  return { ok: true, assignment: kept, changed: [opened] };
}

/**
 * Completes `kept` in place: `giver` has no person and `receiver` has no
 * Santa. Returns the Santa who changed last: `giver` when the giver gives to
 * the receiver, or the Santa of the pair that opened. Returns undefined, with
 * `kept` unchanged, when no repair exists.
 */
function close(
  kept: Map<string, string>,
  exclusions: readonly ExclusionPair[],
  giver: string,
  receiver: string,
  random: RandomSource,
): string | undefined {
  // A two-way rule forbids both directions, a one-way rule only its Santa `a` to its person `b`.
  const forbidden = new Set(
    exclusions.flatMap(({ a, b, oneWay }) =>
      oneWay ? [pairKey(a, b)] : [pairKey(a, b), pairKey(b, a)],
    ),
  );
  const allowed = (santa: string, person: string) =>
    santa !== person && !forbidden.has(pairKey(santa, person));

  if (allowed(giver, receiver)) {
    kept.set(giver, receiver);
    return giver;
  }
  const places = [...kept].filter(
    ([santa, person]) => allowed(santa, receiver) && allowed(giver, person),
  );
  if (places.length === 0) {
    return undefined;
  }
  const place = places[random(places.length)];
  if (place === undefined) {
    throw new Error("The random source gave a number outside its limit.");
  }
  const [santa, person] = place;
  kept.set(santa, receiver);
  kept.set(giver, person);
  return santa;
}

/** One key for an ordered pair of ids. JSON keeps any two ids apart. */
function pairKey(santa: string, person: string): string {
  return JSON.stringify([santa, person]);
}

/**
 * Checks that the input is an assignment: nobody gives to themselves, every
 * person is also a Santa, and no two Santas give to the same person. Throws an
 * Error with a message that says what is wrong.
 */
function checkAssignment(assignment: ReadonlyMap<string, string>): void {
  const people = new Set<string>();
  for (const [santa, person] of assignment) {
    if (santa === person) {
      throw new Error(`A member gives to themselves: "${santa}".`);
    }
    if (!assignment.has(person)) {
      throw new Error(`A member receives but gives to nobody: "${person}".`);
    }
    if (people.has(person)) {
      throw new Error(`Two members give to the same member: "${person}".`);
    }
    people.add(person);
  }
}
