import { type } from "arktype";
import { textLine } from "./auth";
import { uuid } from "./exchange";

/*
 * Elf Mail (ticket 12): each person has two threads. The "santa" thread is the one with their
 * Secret Santa, who never has a name, a colour, or an id there. The "person" thread is the one
 * with the person they buy for.
 */

/** The text of one note: one line, trimmed, 1 to 500 characters. */
const noteText = type("string.trim").to(textLine(1, 500));

/**
 * The body of `POST /api/exchanges/:id/mail/to-person`: a note or a clue from the Santa.
 * `personMemberId` names the person that the screen shows; if the Santa has another person
 * now, the API answers 409 and saves nothing.
 */
export const NoteToPersonBody = type({
  personMemberId: uuid,
  kind: "'note' | 'clue'",
  text: noteText,
}).onUndeclaredKey("reject");
export type NoteToPersonBody = typeof NoteToPersonBody.infer;

/**
 * The body of `POST /api/exchanges/:id/mail/to-santa`: the answer of the person. `replyTo` is a
 * note of the Santa that the screen shows; if it is not in the thread with the current Santa
 * (the Santa changed), the API answers 409 and saves nothing.
 */
export const NoteToSantaBody = type({ text: noteText, replyTo: uuid }).onUndeclaredKey("reject");
export type NoteToSantaBody = typeof NoteToSantaBody.infer;

/**
 * The body of `POST /api/exchanges/:id/mail/read`: the thread whose notes the person read, and
 * `upTo`, the newest note of it that the screen showed. A later note stays unread.
 */
export const ReadThreadBody = type({ thread: "'santa' | 'person'", upTo: uuid }).onUndeclaredKey(
  "reject",
);
export type ReadThreadBody = typeof ReadThreadBody.infer;

/** The body of `POST /api/exchanges/:id/mail/guesses`: the one guess of the person for a clue. */
export const GuessBody = type({ clueId: uuid, memberId: uuid }).onUndeclaredKey("reject");
export type GuessBody = typeof GuessBody.infer;

/**
 * The fields of one note as the signed-in person reads it. `mine` says that they wrote it;
 * `unread` is true for a note of the other side that they have not read yet.
 */
const noteFields = {
  id: "string",
  mine: "boolean",
  text: "string",
  sentAt: "string",
  unread: "boolean",
} as const;

/** One note of the thread with the Secret Santa. A clue carries its number and the guess, if any. */
export const SantaThreadNote = type({
  ...noteFields,
  clue: type({ number: "number", guess: "string | null" }).or("null"),
});
export type SantaThreadNote = typeof SantaThreadNote.infer;

/** One note of the thread with the person. A clue says whether the person guessed, never who. */
export const PersonThreadNote = type({
  ...noteFields,
  clue: type({ number: "number", guessed: "boolean" }).or("null"),
});
export type PersonThreadNote = typeof PersonThreadNote.infer;

/** The thread with the Secret Santa: the notes and the count of unread ones. No Santa. */
export const SantaThread = type({ notes: SantaThreadNote.array(), unread: "number" });
export type SantaThread = typeof SantaThread.infer;

/**
 * The thread with the person that the Santa buys for. `revealed` says that the Santa opened the
 * box; the screen shows the person only then.
 */
export const PersonThread = type({
  person: { memberId: "string", displayName: "string", avatarColor: "string" },
  revealed: "boolean",
  notes: PersonThreadNote.array(),
  unread: "number",
});
export type PersonThread = typeof PersonThread.infer;

/**
 * The answer of `GET /api/exchanges/:id/mail`. `open` is false when the exchange ended: the
 * threads stay readable and nobody writes. `restarted` is true when Elf Mail started fresh for
 * everyone (a new draw or a change after the draw) and this person has not seen the notice yet
 * (`POST /api/exchanges/:id/mail/seen`).
 */
export const ElfMail = type({
  open: "boolean",
  restarted: "boolean",
  santa: SantaThread,
  person: PersonThread,
});
export type ElfMail = typeof ElfMail.infer;

/** The answer of `POST /api/exchanges/:id/mail/to-person`: the saved note. */
export const NoteToPersonAnswer = type({ note: PersonThreadNote });
export type NoteToPersonAnswer = typeof NoteToPersonAnswer.infer;

/** The answer of `POST /api/exchanges/:id/mail/to-santa`: the saved note. */
export const NoteToSantaAnswer = type({ note: SantaThreadNote });
export type NoteToSantaAnswer = typeof NoteToSantaAnswer.infer;
