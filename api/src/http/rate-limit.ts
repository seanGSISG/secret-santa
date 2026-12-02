/**
 * The answer of the limiter: `allowed`, or the number of seconds that the person must wait.
 * `retryAfterSeconds` is at least 1, so that a `Retry-After` header is never `0`.
 */
export type LimitCheck = { allowed: boolean; retryAfterSeconds: number };

type Rule = { key: string; max: number; windowMs: number };

/**
 * The rules of the sign-in link: 5 per email address in 15 minutes, 50 per network in 15 minutes
 * (a family sits behind one network), and 100 in total in one hour (the budget of the mail).
 */
const rules: Rule[] = [
  { key: "email", max: 5, windowMs: 15 * 60 * 1000 },
  { key: "ip", max: 50, windowMs: 15 * 60 * 1000 },
  { key: "total", max: 100, windowMs: 60 * 60 * 1000 },
];

/** A network address longer than this becomes one shared key, so that a key stays bounded. */
const maxAddressLength = 64;

export type RateLimiter = {
  /**
   * Reports whether one request is allowed, and stores it when it is. A refused request stores
   * nothing, so the block ends with the oldest allowed request and the map grows only with
   * allowed requests. There is no timer.
   *
   * @example
   * const check = limiter.check({ email: "alice@family.example", ip: "203.0.113.1" });
   */
  check(keys: { email: string; ip: string }): LimitCheck;
  /** The number of keys in memory. For the test of the growth of the limiter. */
  size(): number;
};

/**
 * The rate limiter of the sign-in link, in memory. It runs in our route, in front of the
 * sign-in library, and it does not depend on whether an address is known. `now` is the clock;
 * a test passes a fake one.
 */
export function createRateLimiter(now: () => number = Date.now): RateLimiter {
  const attempts = new Map<string, number[]>();

  return {
    check(keys) {
      const time = now();
      const network = keys.ip.length <= maxAddressLength ? keys.ip : "unknown";
      // Pass one looks without the new request; pass two stores. A key then holds at most `max`
      // times, and a refused request leaves every list as it was.
      const lists = rules.map((rule) => {
        const key =
          rule.key === "total"
            ? "total"
            : `${rule.key}:${rule.key === "ip" ? network : keys.email}`;
        const times = (attempts.get(key) ?? []).filter((value) => value > time - rule.windowMs);
        return { key, rule, times };
      });

      let waitSeconds = 0;
      for (const { rule, times } of lists) {
        if (times.length === rule.max) {
          const oldest = times[0] ?? time;
          waitSeconds = Math.max(waitSeconds, Math.ceil((oldest + rule.windowMs - time) / 1000));
        }
      }
      if (waitSeconds > 0) {
        return { allowed: false, retryAfterSeconds: Math.max(1, waitSeconds) };
      }

      for (const { key, times } of lists) {
        times.push(time);
        attempts.set(key, times);
      }
      // One sweep when the map is large: a key whose newest time is older than one hour is dead.
      if (attempts.size > 1000) {
        const deadBefore = time - 60 * 60 * 1000;
        for (const [key, times] of attempts) {
          if ((times.at(-1) ?? 0) < deadBefore) {
            attempts.delete(key);
          }
        }
      }
      return { allowed: true, retryAfterSeconds: 0 };
    },

    size() {
      return attempts.size;
    },
  };
}

/**
 * The address of the client. `trustedHeader` names the header that the deployment sets with the
 * address of the person (empty: no header is trusted); when it is set and present, the answer is
 * its first address. Else the answer is the address of the connection, or `unknown`. A header that
 * the client can send, like `x-forwarded-for` behind no proxy, is never read on its own.
 */
export function clientIp(
  request: Request,
  remoteAddress: string | undefined,
  trustedHeader: string,
): string {
  if (trustedHeader !== "") {
    const value = request.headers.get(trustedHeader);
    if (value !== null) {
      const first = value.split(",")[0]?.trim();
      if (first) return first;
    }
  }
  return remoteAddress ?? "unknown";
}
