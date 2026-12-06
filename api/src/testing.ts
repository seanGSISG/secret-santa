import type { createApp } from "./app";
import type { Db } from "./db/client";
import type { Env } from "./env";
import { MemoryMailTransport } from "./mail/memory";

/**
 * The settings of the API for tests: the memory database of the file, a fixed secret, and
 * the local origin of the web app. Nothing here is a real credential.
 */
export const testSettings: Env = {
  nodeEnv: "test",
  port: 3001,
  appUrl: "http://localhost:5173",
  secret: "test-secret-of-the-api-tests-0123456789",
  clientIpHeader: "",
  mail: {
    transport: "memory",
    azureTenantId: "",
    azureClientId: "",
    azureClientSecret: "",
    from: "",
    smtpHost: "",
    smtpPort: 587,
    smtpUser: "",
    smtpPass: "",
  },
  dbDriver: "pglite",
  databaseUrl: "",
  organizerEmails: [],
  blobReadWriteToken: "",
};

/** A mail transport that prints nothing: tests read the mails from `outbox`. */
export const quietMail = () => new MemoryMailTransport(false);

/** The app as the tests drive it. */
export type TestApp = ReturnType<typeof createApp>;

/** One unique network per sign-in, so that only the rule under test counts. */
let ipCounter = 0;
const nextIp = (): string => {
  ipCounter = (ipCounter % 250) + 1;
  return `192.0.2.${ipCounter}`;
};

/**
 * Runs the real sign-in flow for one address (ask for a link, read the link in `outbox`,
 * open it) and returns the session cookie. Each address must be different for each user:
 * the sign-in limits an address to 5 links in 15 minutes.
 *
 * @example
 * const cookie = await signInUser(app, mail, "alice@family.example");
 * await app.request("/api/me", { headers: { cookie } });
 */
export async function signInUser(
  app: TestApp,
  mail: MemoryMailTransport,
  email: string,
): Promise<string> {
  // The third argument is the request environment: the limiter of the sign-in link reads the
  // address of the connection from it when no header is trusted (`app.request` leaves it out).
  await app.request(
    "/api/auth/link",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    },
    { remoteAddress: nextIp() },
  );
  const link = mail.outbox
    .at(-1)
    ?.text.split("\n")
    .find((line) => line.startsWith("http"));
  if (!link) throw new Error("The sign-in mail has no link.");
  const signedIn = await app.request(link, undefined, { remoteAddress: nextIp() });
  const cookie = signedIn.headers
    .getSetCookie()
    .find((value) => value.startsWith("better-auth.session_token="))
    ?.split(";")[0];
  if (!cookie) throw new Error("The sign-in link set no session cookie.");
  return cookie;
}

/**
 * Fills the profile of the person behind the cookie, so that they may create an exchange
 * and accept an invite.
 *
 * @example
 * await fillProfile(app, cookie, "Alice");
 */
export async function fillProfile(app: TestApp, cookie: string, displayName: string) {
  const response = await app.request("/api/me/profile", {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      displayName,
      avatarColor: "amber",
      hints: ["warm socks"],
      pleaseNo: "no candles",
    }),
  });
  if (response.status !== 200) throw new Error("The profile was not filled.");
}

/**
 * A database that runs `before` first when the first raw statement runs (the insert of a note,
 * the save of a draw): a change that another request commits between the read of a route and
 * its write.
 */
export function changeBeforeExecute(db: Db, before: () => Promise<unknown>): Db {
  let armed = true;
  return new Proxy(db, {
    get(target, prop) {
      const found = Reflect.get(target, prop);
      if (prop !== "execute" || typeof found !== "function") return found;
      return async (...args: unknown[]) => {
        if (armed) {
          armed = false;
          await before();
        }
        return found.apply(target, args);
      };
    },
  });
}
