import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink } from "better-auth/plugins/magic-link";
import type { Db } from "../db/client";
import * as schema from "../db/schema";
import type { Env } from "../env";
import { pickLocale } from "../i18n";
import { renderSignInMail } from "../mail/sign-in-mail";
import type { MailTransport } from "../mail/transport";
import { mayHaveAccount } from "./invite-only";

/**
 * Builds the sign-in library: Better Auth with the emailed one-time link as the only sign-in
 * method. Email and password are off, and no other plugin runs. The session lasts 45 days
 * and its end moves when it is used after one day. In the invite-only mode the library makes no
 * account for an address that `mayHaveAccount` refuses.
 *
 * @example
 * const auth = createAuth({ db, mail, settings });
 * const session = await auth.api.getSession({ headers: request.headers });
 */
export function createAuth(deps: { db: Db; mail: MailTransport; settings: Env }) {
  return betterAuth({
    baseURL: deps.settings.appUrl,
    secret: deps.settings.secret,
    trustedOrigins: [deps.settings.appUrl],
    emailAndPassword: { enabled: false },
    session: { expiresIn: 60 * 60 * 24 * 45, updateAge: 60 * 60 * 24 },
    // Our own limiter stands in front of the library route, so the built-in one is off.
    rateLimit: { enabled: false },
    // The cookie follows the scheme of the public address: a home install on plain HTTP must
    // still receive its cookie, and an HTTPS address gets the `__Secure-` prefix.
    advanced: { useSecureCookies: new URL(deps.settings.appUrl).protocol === "https:" },
    database: drizzleAdapter(deps.db, { provider: "pg", schema }),
    // The last guard of the invite-only mode: whichever route of the library would make a new
    // account, an address that may not have one gets none, also with a link that was sent
    // before the mode changed. It covers new accounts only: an existing account keeps its
    // sessions, and its unexpired link still works.
    databaseHooks: {
      user: {
        create: {
          before: (user) => mayHaveAccount(deps.db, deps.settings.organizerEmails, user.email),
        },
      },
    },
    plugins: [
      magicLink({
        expiresIn: 60 * 15,
        // The database keeps a SHA-256 hash of the token, never the token itself.
        storeToken: "hashed",
        sendMagicLink: async ({ email, url }, ctx) => {
          await deps.mail.send({
            to: email,
            ...renderSignInMail({
              appUrl: deps.settings.appUrl,
              url,
              // The language of the request that asked for the link.
              locale: pickLocale(ctx?.headers?.get("accept-language")),
            }),
          });
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
