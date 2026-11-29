/**
 * The answer of the limiter: `allowed`, or the number of seconds that the person must wait.
 * `retryAfterSeconds` is at least 1, so that a `Retry-After` header is never `0`.
 */
export type LimitCheck = { allowed: boolean; retryAfterSeconds: number };

type Rule = { key: string; max: number; windowMs: number };

/** The rules of the sign-in link: per address, per network, and in total (the mail budget). */
const rules: Rule[] = [
  { key: "email", max: 5, windowMs: 15 * 60 * 1000 },
  { key: "ip", max: 20, windowMs: 15 * 60 * 1000 },
  { key: "total", max: 100, windowMs: 60 * 60 * 1000 },
];

export type RateLimiter = {
  /**
   * Records one request and reports whether it is allowed. Old attempts leave the arrays
   * when they are read; there is no timer.
   *
   * @example
   * const check = limiter.check({ email: "alice@family.example", ip: "203.0.113.1" });
   */
  check(keys: { email: string; ip: string }): LimitCheck;
};

/**
 * The rate limiter of the sign-in link, in memory. It runs in our route, in front of the
 * sign-in library, and it does not depend on whether an address is known.
 */
export function createRateLimiter(): RateLimiter {
  const attempts = new Map<string, number[]>();

  const record = (key: string, now: number, windowMs: number): number[] => {
    const fresh = (attempts.get(key) ?? []).filter((time) => time > now - windowMs);
    fresh.push(now);
    attempts.set(key, fresh);
    return fresh;
  };

  return {
    check(keys) {
      const now = Date.now();
      let waitSeconds = 0;
      for (const rule of rules) {
        const key =
          rule.key === "email" || rule.key === "ip" ? `${rule.key}:${keys[rule.key]}` : rule.key;
        const times = record(key, now, rule.windowMs);
        if (times.length > rule.max) {
          const oldest = times[0];
          if (oldest !== undefined) {
            waitSeconds = Math.max(waitSeconds, Math.ceil((oldest + rule.windowMs - now) / 1000));
          }
        }
      }
      return waitSeconds === 0
        ? { allowed: true, retryAfterSeconds: 0 }
        : { allowed: false, retryAfterSeconds: Math.max(1, waitSeconds) };
    },
  };
}

/**
 * The address of the client: the first address of `X-Forwarded-For` when the header exists
 * (the deployment puts its proxies in a row), else the address of the connection.
 * `env` is the request environment of Hono; on Bun it holds `remote.address`.
 */
export function clientIp(request: Request, env: unknown): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  if (typeof env !== "object" || env === null || !("remote" in env)) return "unknown";
  const remote: unknown = env.remote;
  if (typeof remote !== "object" || remote === null || !("address" in remote)) return "unknown";
  const address: unknown = remote.address;
  return typeof address === "string" ? address : "unknown";
}
