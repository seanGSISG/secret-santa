import type { RandomSource } from "./assignment";

/**
 * A deterministic random source for the tests of the draw and of the repair:
 * mulberry32. Returns an integer in [0, limit) with the granularity of 2^-32,
 * so the exact sampler sees one value per draw.
 *
 * @example
 * const result = draw(ids, pairs, seededRandom(7)); // the same result on every run
 */
export function seededRandom(seed: number): RandomSource {
  let state = seed >>> 0;
  return (limit: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    const unit = ((mixed ^ (mixed >>> 14)) >>> 0) / 0x1_0000_0000;
    return Math.floor(unit * limit);
  };
}
