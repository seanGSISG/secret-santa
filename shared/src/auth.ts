import { type } from "arktype";

/**
 * An email address. The schema trims the value and makes it lower-case, and accepts at most
 * 254 characters (the practical limit of the standard).
 */
export const emailAddress = type("string.trim")
  .pipe((value: string) => value.toLowerCase())
  .narrow(
    (value, ctx) =>
      (value.length >= 3 && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) ||
      ctx.mustBe("an email address of at most 254 characters"),
  );

/**
 * A relative path inside the app: it starts with one slash, never with two, and is at most
 * 200 characters. An absolute address is not valid, so a link can never carry a person to
 * another origin.
 */
const relativePath = type.string
  .atMostLength(200)
  .narrow(
    (value, ctx) =>
      (value.startsWith("/") && !value.startsWith("//")) ||
      ctx.mustBe("a path that starts with one slash"),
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
 * The query of `GET /api/auth/magic-link/verify`. This is a navigation from the inbox, so a
 * query key that this schema does not name is ignored, not rejected: a mail program may add
 * its own keys to a link.
 */
export const MagicLinkVerifyQuery = type({
  token: "string >= 1",
  "callbackURL?": relativePath,
});
export type MagicLinkVerifyQuery = typeof MagicLinkVerifyQuery.infer;

/** The five avatar hues of the tokens of the web app. */
const avatarColor = "'amber' | 'pine' | 'rose' | 'sky' | 'violet'";

/** Three short hints about what a person likes. */
const hints = type("1 <= (1 <= string <= 80)[] <= 3");

/** Up to five fun facts. Empty when the person writes none. */
const funFacts = type("(string <= 80)[] <= 5").default(() => []);

/**
 * The body of `PUT /api/me/profile`: it creates or updates the profile of the person who is
 * signed in.
 */
export const ProfileBody = type({
  displayName: "1 <= string <= 40",
  avatarColor,
  hints,
  pleaseNo: "string <= 160",
  funFacts,
}).onUndeclaredKey("reject");
export type ProfileBody = typeof ProfileBody.infer;
