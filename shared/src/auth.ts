import { type } from "arktype";
import { shownCharacter } from "./avatars";

/**
 * Each control character that no text of the API accepts: C0 (U+0000 to U+001F), DEL (U+007F), and
 * C1 (U+0080 to U+009F). PostgreSQL refuses some of them, and a browser URL parser strips others,
 * so one shared check refuses them all.
 */
const isControlCharacter = (character: string): boolean => {
  const code = character.codePointAt(0) ?? 0;
  return code <= 0x1f || code === 0x7f || (code >= 0x80 && code <= 0x9f);
};
export const hasControlCharacter = (value: string): boolean =>
  Array.from(value).some(isControlCharacter);

/**
 * An email address. The schema trims the value and makes it lower-case, and accepts at most 254
 * characters (the practical limit of the standard). The pattern is the one of the sign-in library,
 * so an address that passes here also passes there.
 */
const libraryEmailPattern =
  /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;
export const emailAddress = type("string.trim")
  .pipe((value: string) => value.toLowerCase())
  .narrow(
    (value, ctx) =>
      (value.length <= 254 && libraryEmailPattern.test(value)) ||
      ctx.mustBe("an email address of at most 254 characters"),
  );

/**
 * A relative path inside the app: it starts with one slash, never with two, holds no backslash and
 * no control character, and is at most 200 characters. A browser reads a backslash as a slash and
 * strips tabs and new lines, so `/\evil.example` and `/<TAB>/evil.example` would leave the origin;
 * the check refuses every form of that.
 */
const relativePath = type.string
  .atMostLength(200)
  .narrow(
    (value, ctx) =>
      (value.startsWith("/") &&
        !value.startsWith("//") &&
        !value.includes("\\") &&
        !hasControlCharacter(value)) ||
      ctx.mustBe("a path inside the app"),
  );

/**
 * The body of `POST /api/auth/link`. `next` is where the person lands after the link.
 * `onUndeclaredKey("reject")`: a field that this schema does not name makes the request invalid.
 */
export const SignInLinkRequest = type({
  email: emailAddress,
  "next?": relativePath,
}).onUndeclaredKey("reject");
export type SignInLinkRequest = typeof SignInLinkRequest.infer;

/**
 * A key of the verify query that the library also reads (`errorCallbackURL`, `newUserCallbackURL`).
 * The key must be absent: when it is present, the library would send the person to an address that
 * comes from the query, and one of those addresses can name another origin. The schema marks it
 * optional, so the check runs only when the key is there.
 */
const refusedKey = type.string.narrow((_, ctx) => ctx.mustBe("absent"));

/**
 * The query of `GET /api/auth/magic-link/verify`. This is a navigation from the inbox, so a
 * query key that this schema does not name is ignored, not rejected: a mail program may add its
 * own keys to a link. `token` is exactly the 32 letters that the library generates.
 */
export const MagicLinkVerifyQuery = type({
  token: type.string.narrow(
    (value, ctx) => /^[A-Za-z]{32}$/.test(value) || ctx.mustBe("a link token of 32 letters"),
  ),
  "callbackURL?": relativePath,
  "errorCallbackURL?": refusedKey,
  "newUserCallbackURL?": refusedKey,
});
export type MagicLinkVerifyQuery = typeof MagicLinkVerifyQuery.infer;

/** The five avatar hues of the tokens of the web app. */
export const avatarColor = type("'amber' | 'pine' | 'rose' | 'sky' | 'violet'");

/** One line of text that a person writes: no control character, `min` to `max` characters. */
export const textLine = (min: number, max: number) =>
  type.string
    .atLeastLength(min)
    .atMostLength(max)
    .narrow(
      (value, ctx) =>
        !hasControlCharacter(value) || ctx.mustBe("a text without control characters"),
    );

/** Three short hints about what a person likes. */
const hints = type("1 <= (1 <= string <= 80)[] <= 3").narrow(
  (value, ctx) =>
    !value.some(hasControlCharacter) || ctx.mustBe("texts without control characters"),
);

/** Up to five fun facts. Empty when the person writes none. */
const funFacts = type("(string <= 80)[] <= 5")
  .narrow(
    (value, ctx) =>
      !value.some(hasControlCharacter) || ctx.mustBe("texts without control characters"),
  )
  .default(() => []);

/**
 * The body of `PUT /api/me/profile`: it creates or updates the profile of the person who is
 * signed in. `avatarCharacter` is the character avatar, or null for the colour and the initial
 * only; a body without it keeps the character that the profile has.
 */
export const ProfileBody = type({
  displayName: textLine(1, 40),
  avatarColor,
  "avatarCharacter?": shownCharacter,
  hints,
  pleaseNo: textLine(0, 160),
  funFacts,
}).onUndeclaredKey("reject");
export type ProfileBody = typeof ProfileBody.infer;
