import { characterOf, ProfileBody } from "@secret-santa/shared";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { Auth } from "../auth/auth";
import { mayCreateExchange } from "../auth/invite-only";
import type { Db } from "../db/client";
import { profiles } from "../db/schema";
import { jsonBody } from "../http/json-body";
import { errorsOf, requestedLocale } from "../i18n";

/**
 * `GET /api/me`: the person who is signed in, with their profile, and whether they may create an
 * exchange (false only in the invite-only mode). `PUT /api/me/profile`: creates or updates that
 * profile; a body without `avatarCharacter` keeps the character avatar of the profile.
 *
 * Both store the language of the request (`Accept-Language`, which the web app sets to the
 * language that it shows) in the profile: the mails to this person are in it.
 */
export function meRoutes(deps: { db: Db; auth: Auth; organizerEmails: readonly string[] }) {
  const app = new Hono();

  app.get("/me", async (c) => {
    const session = await deps.auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json({ user: null });
    }
    const [profile] = await deps.db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, session.user.id));
    const locale = requestedLocale(c);
    if (profile && locale !== undefined && profile.locale !== locale) {
      await deps.db.update(profiles).set({ locale }).where(eq(profiles.userId, session.user.id));
    }
    return c.json({
      user: { id: session.user.id, email: session.user.email },
      profile: profile
        ? {
            displayName: profile.displayName,
            avatarColor: profile.avatarColor,
            avatarCharacter: characterOf(profile.avatarCharacter),
            hints: profile.hints,
            pleaseNo: profile.pleaseNo,
            funFacts: profile.funFacts,
          }
        : null,
      canCreateExchange: mayCreateExchange(deps.organizerEmails, session.user.email),
    });
  });

  app.put("/me/profile", jsonBody(ProfileBody), async (c) => {
    const session = await deps.auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json({ message: errorsOf(c).signInBeforeProfile }, 401);
    }
    const body = c.req.valid("json");
    const locale = requestedLocale(c);
    const now = new Date();
    // One upsert statement: no read, no transaction (the database of the API is reached over
    // HTTP, and a batch there cannot read what another statement wrote).
    await deps.db
      .insert(profiles)
      .values({
        userId: session.user.id,
        displayName: body.displayName,
        avatarColor: body.avatarColor,
        avatarCharacter: body.avatarCharacter,
        hints: body.hints,
        pleaseNo: body.pleaseNo,
        funFacts: body.funFacts,
        locale,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: profiles.userId,
        set: {
          displayName: body.displayName,
          avatarColor: body.avatarColor,
          // Undefined (a body without the field) leaves the column as it is.
          avatarCharacter: body.avatarCharacter,
          hints: body.hints,
          pleaseNo: body.pleaseNo,
          funFacts: body.funFacts,
          // Undefined (a request without the header) leaves the language as it is.
          locale,
          updatedAt: now,
        },
      });
    return c.json({ ok: true });
  });

  return app;
}
