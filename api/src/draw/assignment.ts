/**
 * The draw algorithm, as one pure module: no database, no API, no clock. It
 * works with member ids only; names and messages belong to the API.
 *
 * A valid assignment gives every member exactly one person to buy for: nobody
 * has themselves, and no rule is broken. A rule is an exclusion pair: the two
 * never draw each other, or, one way, `a` never draws `b` (the Santa of last
 * year) while `b` may draw `a`. A valid assignment is a perfect matching of the
 * bipartite graph "Santa gives to recipient" without the self pairs and the
 * pairs that the rules forbid, so an augmenting-path algorithm (Kuhn) decides
 * whether a draw is possible at all.
 *
 * @example
 * const result = draw(["alice", "bob", "clara", "dave"], [{ a: "alice", b: "bob" }]);
 * if (result.ok) {
 *   result.assignment.get("alice"); // "clara" or "dave"
 * } else {
 *   result.reason; // why no assignment exists
 * }
 */

/**
 * One rule of the draw. Without `oneWay` the two members never draw each other,
 * and the pair has no order: {a, b} is {b, a}. With `oneWay`, the Santa `a`
 * never draws `b`, and `b` may still draw `a`.
 */
export interface ExclusionPair {
  readonly a: string;
  readonly b: string;
  readonly oneWay?: boolean;
}

/** One pair that a draw must keep: `santa` gives to `recipient`. */
export interface Pin {
  readonly santa: string;
  readonly recipient: string;
}

/**
 * A source of randomness for the draw. Returns one uniformly distributed
 * integer in [0, limit). `limit` is a positive safe integer (at most 2^53).
 * The default source uses `crypto.getRandomValues` without modulo bias; a test
 * can pass a seeded source.
 */
export type RandomSource = (limit: number) => number;

/** Why no valid assignment exists. */
export type DrawReason =
  /** Fewer than two members take part. */
  | { readonly kind: "too-few" }
  /** The rules leave each named member nobody to give to. */
  | { readonly kind: "no-recipient"; readonly members: readonly string[] }
  /**
   * The named rules together make the draw impossible; removing any one rule
   * makes it possible again. A one-way rule keeps its direction (`a` never
   * draws `b`). `members` are the members that the rules name.
   */
  | {
      readonly kind: "exclusions";
      readonly pairs: readonly ExclusionPair[];
      readonly members: readonly string[];
    }
  /**
   * Only from `draw` with pins: a draw exists, but not one that keeps the named pins. Together
   * they leave no assignment (or one of them breaks a rule), and without any one of them an
   * assignment that keeps the others exists.
   */
  | { readonly kind: "pins"; readonly pins: readonly Pin[] }
  /** Only from `draw`: the rejection sampler found no valid assignment within its limit. `canDraw` never gives this reason. */
  | { readonly kind: "search-exhausted" };

/** The answer of `canDraw`: the draw is possible, or it is not. */
export type CanDrawResult = { ok: true } | { ok: false; reason: CanDrawReason };

/** The reasons that `canDraw` can give: the ones that need no pin and no sampler. */
export type CanDrawReason = Exclude<DrawReason, { kind: "search-exhausted" | "pins" }>;

/** The answer of `draw`: the assignment, or why no assignment exists. */
export type DrawResult =
  | { ok: true; assignment: ReadonlyMap<string, string> }
  | { ok: false; reason: DrawReason };

/**
 * Up to this many members the sampler is exactly uniform. 18! is about
 * 6.4·10^15, the largest factorial below 2^53, so every count in the dynamic
 * program stays an exact integer.
 */
const EXACT_LIMIT = 18;

/** The rejection sampler never tries more shuffles than this. */
const REJECTION_ATTEMPTS = 100_000;

/**
 * Says whether a valid assignment exists, without building one. Fast enough
 * for the organizer screen. Throws an Error with a clear message on wrong
 * input (the same checks as `draw`).
 *
 * @example
 * canDraw(["alice", "bob"], []); // { ok: true }
 * canDraw(["alice", "bob"], [{ a: "alice", b: "bob" }]);
 * // { ok: false, reason: { kind: "no-recipient", members: ["alice", "bob"] } }
 */
export function canDraw(
  members: readonly string[],
  exclusions: readonly ExclusionPair[],
): CanDrawResult {
  const failure = findFailure(prepare(members, exclusions));
  return failure === undefined ? { ok: true } : { ok: false, reason: failure };
}

/**
 * Draws the assignment: one recipient for every member, uniform among all
 * valid assignments, from `random` (the cryptographic source by default). Up
 * to 18 members the sampling is exactly uniform; above that the sampler
 * rejects unbiased shuffles until one is a valid assignment, within a fixed
 * limit. With `pins`, the assignment keeps each pinned pair and is uniform
 * among the valid assignments that do (the limit of 18 then counts the members
 * that no pin holds); pins that leave none give the reason `pins`. Throws an
 * Error with a clear message on wrong input.
 *
 * @example
 * const result = draw(["alice", "bob", "clara"], []);
 * if (result.ok) result.assignment.get("alice"); // "bob" or "clara"
 * draw(members, rules, secureRandom, [{ santa: "alice", recipient: "bob" }]); // alice keeps bob
 */
export function draw(
  members: readonly string[],
  exclusions: readonly ExclusionPair[],
  random: RandomSource = secureRandom,
  pins: readonly Pin[] = [],
): DrawResult {
  const prepared = prepare(members, exclusions);
  const failure = findFailure(prepared);
  if (failure !== undefined) {
    return { ok: false, reason: failure };
  }
  const { n, ids, pairs } = prepared;
  const fixed = indexPins(ids, pins);
  const free = allowedMatrix(n, pairs);
  const blocking = blockingPins(n, free, fixed);
  if (blocking.length > 0) {
    const named = blocking.map((pin) => ({ santa: idAt(ids, pin.u), recipient: idAt(ids, pin.v) }));
    return { ok: false, reason: { kind: "pins", pins: named } };
  }
  // The pins are pairs of the answer. The sampler draws the rest: the Santas and the
  // recipients that no pin holds, which are equally many. Without pins that is everyone.
  const held = new Set(fixed.map((pin) => pin.v));
  const givers = new Set(fixed.map((pin) => pin.u));
  const santas = ids.flatMap((_, index) => (givers.has(index) ? [] : [index]));
  const recipients = ids.flatMap((_, index) => (held.has(index) ? [] : [index]));
  const m = santas.length;
  const rest = new Uint8Array(m * m);
  for (const [row, santa] of santas.entries()) {
    for (const [column, recipient] of recipients.entries()) {
      rest[row * m + column] = free[santa * n + recipient] ?? 0;
    }
  }
  const picks =
    m <= EXACT_LIMIT ? sampleExact(m, rest, random) : sampleByRejection(m, rest, random);
  if (picks === undefined) {
    return { ok: false, reason: { kind: "search-exhausted" } };
  }
  const assignment = new Map<string, string>();
  for (const { u, v } of fixed) {
    assignment.set(idAt(ids, u), idAt(ids, v));
  }
  for (const [row, column] of picks.entries()) {
    assignment.set(idAt(ids, santas[row] ?? -1), idAt(ids, recipients[column] ?? -1));
  }
  // The pairs in the order of the members, as a draw without pins gives them.
  return { ok: true, assignment: new Map(ids.map((id) => [id, assignment.get(id) ?? id])) };
}

/** A validated and normalized copy of the draw input, by member index. */
interface Prepared {
  readonly n: number;
  readonly ids: readonly string[];
  readonly pairs: readonly IndexPair[];
}

/**
 * One rule by member index. A two-way rule is in canonical order (u below v);
 * in a one-way rule the Santa `u` never draws `v`.
 */
interface IndexPair {
  readonly u: number;
  readonly v: number;
  readonly oneWay: boolean;
}

/**
 * Validates the input and normalizes it: distinct member ids, rules that name
 * members, no rule with two equal ids, and each rule once. A one-way rule that
 * a two-way rule of the same two members covers drops out.
 * Throws an Error with a message for the person when the input is wrong.
 */
function prepare(members: readonly string[], exclusions: readonly ExclusionPair[]): Prepared {
  const indexOf = new Map<string, number>();
  const ids: string[] = [];
  for (const id of members) {
    if (indexOf.has(id)) {
      throw new Error(`Two members have the same id: "${id}".`);
    }
    indexOf.set(id, ids.length);
    ids.push(id);
  }
  const found: IndexPair[] = [];
  const seen = new Set<string>();
  for (const { a, b, oneWay = false } of exclusions) {
    if (a === b) {
      throw new Error(`An exclusion pair has two equal ids: "${a}".`);
    }
    const ia = indexOf.get(a);
    const ib = indexOf.get(b);
    if (ia === undefined || ib === undefined) {
      const unknown = ia === undefined ? a : b;
      throw new Error(`An exclusion names a member who is not in the list: "${unknown}".`);
    }
    const [u, v] = oneWay || ia < ib ? [ia, ib] : [ib, ia];
    const key = `${u} ${v} ${oneWay}`;
    if (!seen.has(key)) {
      seen.add(key);
      found.push({ u, v, oneWay });
    }
  }
  const bothWays = (u: number, v: number) => seen.has(`${Math.min(u, v)} ${Math.max(u, v)} false`);
  const pairs = found.filter((pair) => !pair.oneWay || !bothWays(pair.u, pair.v));
  return { n: ids.length, ids, pairs };
}

/** One pin by member index: the Santa `u` gives to `v`. */
interface IndexPin {
  readonly u: number;
  readonly v: number;
}

/**
 * The pins by member index. Throws an Error with a message for the person when a pin names a
 * member who is not in the list, or when two pins name the same Santa or the same recipient.
 */
function indexPins(ids: readonly string[], pins: readonly Pin[]): IndexPin[] {
  const indexOf = new Map(ids.map((id, index) => [id, index]));
  const santas = new Set<number>();
  const recipients = new Set<number>();
  return pins.map(({ santa, recipient }) => {
    const u = indexOf.get(santa);
    const v = indexOf.get(recipient);
    if (u === undefined || v === undefined) {
      throw new Error(
        `A pin names a member who is not in the list: "${u === undefined ? santa : recipient}".`,
      );
    }
    if (santas.has(u) || recipients.has(v)) {
      throw new Error(`Two pins name the same member: "${santas.has(u) ? santa : recipient}".`);
    }
    santas.add(u);
    recipients.add(v);
    return { u, v };
  });
}

/**
 * A copy of the allowed matrix where each pin is the only choice: the Santa of a pin may give
 * to its recipient only, and nobody else may give to that recipient. A pin that the rules
 * forbid leaves its Santa nobody, so no assignment exists. `blockingPins` asks it whether an
 * assignment keeps the pins.
 */
function withPins(n: number, allowed: Uint8Array, pins: readonly IndexPin[]): Uint8Array {
  const pinned = allowed.slice();
  for (const { u, v } of pins) {
    const kept = pinned[u * n + v] ?? 0;
    for (let other = 0; other < n; other++) {
      pinned[u * n + other] = 0;
      pinned[other * n + v] = 0;
    }
    pinned[u * n + v] = kept;
  }
  return pinned;
}

/**
 * The pins that stand in the way of a draw: empty when an assignment keeps all the pins.
 * Else the smallest list by greedy removal, as for the rules: while the draw stays impossible
 * without one pin, that pin drops out. The pins that stay block the draw together.
 */
function blockingPins(n: number, allowed: Uint8Array, pins: readonly IndexPin[]): IndexPin[] {
  if (pins.length === 0 || hasPerfectMatching(n, withPins(n, allowed, pins))) {
    return [];
  }
  let blocking = [...pins];
  for (const pin of pins) {
    const without = blocking.filter((one) => one !== pin);
    if (!hasPerfectMatching(n, withPins(n, allowed, without))) {
      blocking = without;
    }
  }
  return blocking;
}

/** The id at an index. Throws when the index is out of range: an internal error. */
function idAt(ids: readonly string[], index: number): string {
  const id = ids[index];
  if (id === undefined) {
    throw new Error(`No member at index ${index}.`);
  }
  return id;
}

/**
 * The allowed pairs as a flat matrix: 1 at [santa * n + recipient] when the
 * santa may give to the recipient. Self pairs are 0. A two-way rule is 0 in
 * both directions, a one-way rule only from its Santa to its person.
 */
function allowedMatrix(n: number, pairs: readonly IndexPair[]): Uint8Array {
  const allowed = new Uint8Array(n * n);
  for (let santa = 0; santa < n; santa++) {
    for (let recipient = 0; recipient < n; recipient++) {
      allowed[santa * n + recipient] = santa === recipient ? 0 : 1;
    }
  }
  for (const { u, v, oneWay } of pairs) {
    allowed[u * n + v] = 0;
    if (!oneWay) allowed[v * n + u] = 0;
  }
  return allowed;
}

/**
 * Says why the draw is impossible, or `undefined` when it is possible. The
 * cheap checks come first, so the possible case costs one matching run.
 */
function findFailure(prepared: Prepared): CanDrawReason | undefined {
  const { n, ids, pairs } = prepared;
  if (n < 2) {
    return { kind: "too-few" };
  }
  const allowed = allowedMatrix(n, pairs);

  // The simple case: a member with an empty row has nobody to give to. A
  // member whom nobody may give to (an empty column, with one-way rules) has
  // no simple name: the general case below names the rules that block.
  const withoutRecipient: string[] = [];
  for (const [member, id] of ids.entries()) {
    const asSanta = member * n;
    let canGive = false;
    for (let other = 0; other < n; other++) {
      if (allowed[asSanta + other] === 1) {
        canGive = true;
        break;
      }
    }
    if (!canGive) {
      withoutRecipient.push(id);
    }
  }
  if (withoutRecipient.length > 0) {
    return { kind: "no-recipient", members: withoutRecipient };
  }

  if (hasPerfectMatching(n, allowed)) {
    return undefined;
  }

  // The general case: keep the smallest list of rules that still blocks the
  // draw. Greedy removal: while dropping one rule keeps the draw impossible,
  // drop it. The rules that stay block the draw together, and dropping any one
  // of them makes the draw possible again.
  const dropped = new Array<boolean>(pairs.length).fill(false);
  for (let index = 0; index < pairs.length; index++) {
    const trial = pairs.filter((_, i) => i !== index && !dropped[i]);
    if (!hasPerfectMatching(n, allowedMatrix(n, trial))) {
      dropped[index] = true;
    }
  }
  const blocking = pairs.filter((_, i) => !dropped[i]);
  const named = new Set<number>(blocking.flatMap(({ u, v }) => [u, v]));
  return {
    kind: "exclusions",
    pairs: blocking.map(({ u, v, oneWay }) => ({ a: idAt(ids, u), b: idAt(ids, v), oneWay })),
    members: ids.filter((_, index) => named.has(index)),
  };
}

/**
 * Kuhn's augmenting-path algorithm: true when every member can be matched
 * with a distinct recipient. A family is small, so O(n·n²) is fast enough.
 */
function hasPerfectMatching(n: number, allowed: Uint8Array): boolean {
  const matchOfRecipient = new Int32Array(n).fill(-1);
  const seen = new Uint8Array(n);
  let matched = 0;
  for (let santa = 0; santa < n; santa++) {
    seen.fill(0);
    if (augment(santa, n, allowed, matchOfRecipient, seen)) {
      matched += 1;
    }
  }
  return matched === n;
}

/** Extends the matching from one unmatched santa, if an augmenting path exists. */
function augment(
  santa: number,
  n: number,
  allowed: Uint8Array,
  matchOfRecipient: Int32Array,
  seen: Uint8Array,
): boolean {
  const base = santa * n;
  for (let recipient = 0; recipient < n; recipient++) {
    if (allowed[base + recipient] !== 1 || seen[recipient] !== 0) {
      continue;
    }
    seen[recipient] = 1;
    const holder = matchOfRecipient[recipient] ?? -1;
    if (holder === -1 || augment(holder, n, allowed, matchOfRecipient, seen)) {
      matchOfRecipient[recipient] = santa;
      return true;
    }
  }
  return false;
}

/**
 * Samples one valid assignment, exactly uniformly. Only called for n of at
 * most 18, after a perfect matching is known to exist. The rows are Santas and
 * the columns recipients; with pins they are the ones that no pin holds.
 *
 * `dp[S]` counts the assignments of the first |S| santas to the recipient set
 * `S` (a member of `S` is a recipient, so |S| is the popcount of the mask).
 * The sampler picks the recipient of each santa from the last to the first:
 * each choice is weighted by the number of ways to complete the assignment
 * (the `dp` of the smaller set), so every valid assignment has the same
 * probability.
 */
function sampleExact(n: number, allowed: Uint8Array, random: RandomSource): number[] {
  const size = 1 << n;
  const dp = new Float64Array(size);
  dp[0] = 1;
  for (let mask = 1; mask < size; mask++) {
    // Clearing a bit lowers the mask, so the smaller sets are already counted.
    const santa = popcount(mask) - 1;
    const base = santa * n;
    let total = 0;
    for (let rest = mask; rest > 0; ) {
      const bit = rest & -rest;
      rest -= bit;
      if (allowed[base + (31 - Math.clz32(bit))] === 1) {
        total += dp[mask - bit] ?? 0;
      }
    }
    dp[mask] = total;
  }
  const recipients: number[] = new Array<number>(n).fill(-1);
  let remaining = size - 1;
  for (let santa = n - 1; santa >= 0; santa--) {
    // The weights of the candidates sum to dp[remaining], by the recurrence.
    let pick = random(dp[remaining] ?? 0);
    const base = santa * n;
    for (let rest = remaining; rest > 0; ) {
      const bit = rest & -rest;
      rest -= bit;
      const recipient = 31 - Math.clz32(bit);
      if (allowed[base + recipient] !== 1) {
        continue;
      }
      const weight = dp[remaining - bit] ?? 0;
      if (pick < weight) {
        recipients[santa] = recipient;
        remaining -= bit;
        break;
      }
      pick -= weight;
    }
  }
  return recipients;
}

/**
 * Samples by rejection: one unbiased shuffle of all the recipients, kept when
 * it is a valid assignment. Each member i gives to the member at order[i].
 * Returns undefined after `REJECTION_ATTEMPTS` shuffles.
 */
function sampleByRejection(
  n: number,
  allowed: Uint8Array,
  random: RandomSource,
): number[] | undefined {
  for (let attempt = 0; attempt < REJECTION_ATTEMPTS; attempt++) {
    const order = shuffledIdentity(n, random);
    let valid = true;
    for (let santa = 0; santa < n; santa++) {
      if (allowed[santa * n + (order[santa] ?? -1)] !== 1) {
        valid = false;
        break;
      }
    }
    if (valid) {
      return order;
    }
  }
  return undefined;
}

/** An unbiased Fisher-Yates shuffle of {0..n-1}: the value at index i is the recipient of member i. */
function shuffledIdentity(n: number, random: RandomSource): number[] {
  const order = Array.from({ length: n }, (_, index) => index);
  for (let i = n - 1; i > 0; i--) {
    const j = random(i + 1);
    const picked = order[j] ?? j;
    order[j] = order[i] ?? i;
    order[i] = picked;
  }
  return order;
}

/**
 * The default random source: a uniform integer in [0, limit) from
 * `crypto.getRandomValues`. Rejection above the largest multiple of `limit`
 * that fits in 53 random bits removes the modulo bias. The repair module uses
 * the same source.
 */
export function secureRandom(limit: number): number {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error(`The random source needs a positive integer limit, got ${limit}.`);
  }
  const words = new Uint32Array(2);
  const span = 2 ** 53;
  const accepted = Math.floor(span / limit) * limit;
  // The standard rejection loop, without bias. Each round has a fresh chance
  // to fall below `accepted`, so the loop ends with probability 1; no bound on
  // the number of rounds is needed (nor useful for uniformity).
  for (;;) {
    crypto.getRandomValues(words);
    // 53 random bits: 32 from the first word, 21 from the top of the second.
    const [high = 0, low = 0] = words;
    const value = high * 2 ** 21 + (low >>> 11);
    if (value < accepted) {
      return value % limit;
    }
  }
}

/** Popcounts of all 16-bit numbers, for the subset counts of the exact sampler. */
const POPCOUNT_16 = new Uint8Array(0x1_0000);
for (let i = 1; i < 0x1_0000; i++) {
  POPCOUNT_16[i] = (POPCOUNT_16[i >>> 1] ?? 0) + (i & 1);
}

/** The number of set bits in a mask of at most 26 bits. */
function popcount(mask: number): number {
  return (POPCOUNT_16[mask & 0xffff] ?? 0) + (POPCOUNT_16[mask >>> 16] ?? 0);
}
