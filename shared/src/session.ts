import { type } from "arktype";

/** The profile of one person: what their Santa and the others may read. */
export const Profile = type({
  displayName: "string",
  avatarColor: "string",
  hints: "string[]",
  pleaseNo: "string",
  funFacts: "string[]",
});
export type Profile = typeof Profile.infer;

const signedIn = type({
  user: { id: "string", email: "string" },
  // The profile is null until the person fills the form, also on the signed-in side.
  profile: Profile.or("null"),
});

/**
 * The answer of `GET /api/me`: `{ user: null }` when nobody is signed in, else the user with
 * their profile. The profile is `null` until the person fills it.
 */
export const Session = type([signedIn, "|", { user: "null" }]);
export type Session = typeof Session.infer;
