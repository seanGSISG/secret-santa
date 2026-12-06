import { type } from "arktype";
import { shownCharacter } from "./avatars";

/** The profile of one person: what their Santa and the others may read. */
export const Profile = type({
  displayName: "string",
  avatarColor: "string",
  avatarCharacter: shownCharacter,
  hints: "string[]",
  pleaseNo: "string",
  funFacts: "string[]",
});
export type Profile = typeof Profile.infer;

const signedIn = type({
  user: { id: "string", email: "string" },
  // The profile is null until the person fills the form, also on the signed-in side.
  profile: Profile.or("null"),
  // False only in the invite-only mode, for an address that ORGANIZER_EMAILS does not name.
  canCreateExchange: "boolean",
});

/**
 * The answer of `GET /api/me`: `{ user: null }` when nobody is signed in, else the user with
 * their profile and whether they may create an exchange. The profile is `null` until the person
 * fills it.
 */
export const Session = type([signedIn, "|", { user: "null" }]);
export type Session = typeof Session.infer;
