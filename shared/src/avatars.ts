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

/**
 * The character avatar of a person in an answer: an id, or null when they show their colour and
 * initial only.
 */
export const shownCharacter = CharacterAvatar.or("null");

/**
 * The character avatar that a stored value names, or null when it names none. The database
 * keeps the id as text with no check, so a row can hold an id that this version of the code
 * does not know (a character that was removed, or one of a newer release): that reads as none.
 *
 * @example
 * characterOf("rudolph") // "rudolph"
 * characterOf("grinch") // null
 */
export function characterOf(stored: string | null | undefined): CharacterAvatar | null {
  return CharacterAvatar.allows(stored) ? stored : null;
}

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
