import type { LimitCheck } from "./rate-limit";

/**
 * A limit for one person, in memory: at most `max` requests in one window. There is no
 * timer, and only a request that is allowed is recorded, so a block ends with the oldest
 * allowed request and the map grows only with people who act. `now` is the clock; a test
 * passes a fake one.
 */
export type UserLimiter = {
  check(user: string): LimitCheck;
  /** The number of people in memory. For the test of the growth of the limiter. */
  size(): number;
};

/**
 * The limiter of the actions of one person: 30 new ideas per minute, 30 reads of a link
 * per minute.
 *
 * @example
 * const limiter = createUserLimiter(30, 60_000);
 * const check = limiter.check(userId);
 */
export function createUserLimiter(
  max: number,
  windowMs: number,
  now: () => number = Date.now,
): UserLimiter {
  const times = new Map<string, number[]>();

  return {
    check(user: string): LimitCheck {
      const time = now();
      const list = (times.get(user) ?? []).filter((value) => value > time - windowMs);
      if (list.length === max) {
        const oldest = list[0] ?? time;
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - time) / 1000)),
        };
      }
      list.push(time);
      times.set(user, list);
      // One sweep when the map is large: a person whose newest request is older than the
      // window is gone.
      if (times.size > 1000) {
        const deadBefore = time - windowMs;
        for (const [key, entries] of times) {
          if ((entries.at(-1) ?? 0) < deadBefore) times.delete(key);
        }
      }
      return { allowed: true, retryAfterSeconds: 0 };
    },

    size(): number {
      return times.size;
    },
  };
}
