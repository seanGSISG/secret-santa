import { type } from "arktype";

/**
 * The ids of the character avatars, in the order the picker shows them. The images are not in
 * this repository: a deployment keeps them in its own private storage (see `docs/runbook.md`),
 * one file per id, and the API serves them to signed-in people.
 */
export const CHARACTER_AVATARS = [
  "bumble",
  "clarice",
  "hermey",
  "mrs-claus",
  "rudolph",
  "sam",
  "santa",
  "yukon-cornelius",
] as const;

/** One character avatar id. */
export const CharacterAvatar = type.enumerated(...CHARACTER_AVATARS);
export type CharacterAvatar = typeof CharacterAvatar.infer;

/** The name the picker shows for each character avatar. */
export const CHARACTER_AVATAR_NAMES = {
  bumble: "Bumble",
  clarice: "Clarice",
  hermey: "Hermey",
  "mrs-claus": "Mrs. Claus",
  rudolph: "Rudolph",
  sam: "Sam",
  santa: "Santa",
  "yukon-cornelius": "Yukon Cornelius",
} as const satisfies Record<CharacterAvatar, string>;

/**
 * The answer of `GET /api/avatars`: the character avatars this deployment can serve, each with
 * the address of its image. Empty when the deployment has no avatar storage: the picker then
 * offers the colors only.
 */
export const AvatarsAnswer = type({
  characters: type({ id: CharacterAvatar, name: "string", url: "string" }).array(),
});
export type AvatarsAnswer = typeof AvatarsAnswer.infer;
