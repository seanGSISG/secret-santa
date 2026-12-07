import { type } from "arktype";
import { shownCharacter } from "./avatars";
import { uuid } from "./exchange";

/** One pair of a draw by member id: `santa` gives to `recipient`. */
export const DrawPair = type({ santa: uuid, recipient: uuid }).onUndeclaredKey("reject");
export type DrawPair = typeof DrawPair.infer;

/** The pairs of one request: at most one for each member of the largest exchange. */
const drawPairs = DrawPair.array().atMostLength(100);

/**
 * The body of `POST /api/exchanges/:id/draw`. The confirmation is needed only after a
 * reveal. `without` names one member who leaves the exchange with this draw: the new draw
 * for everyone else when the removal of the member has no repair. `first` asks for the first
 * draw only: when a draw exists (Draw Night drew on a read in the meantime), nothing changes.
 * `pairs` are the pairs of a preview that the organizer chose: the draw saves exactly them,
 * when they are still a valid draw of the members and the rules. Without `pairs` the draw is
 * random.
 */
export const DrawBody = type({
  "confirm?": "boolean",
  "without?": uuid,
  "first?": "boolean",
  "pairs?": drawPairs,
}).onUndeclaredKey("reject");
export type DrawBody = typeof DrawBody.infer;

/** The answer of `POST /api/exchanges/:id/draw`: the draw ran, and how many mails failed. */
export const DrawAnswer = type({
  ok: "boolean",
  members: "number",
  mailsFailed: "number",
});
export type DrawAnswer = typeof DrawAnswer.infer;

/**
 * The body of `POST /api/exchanges/:id/draw/preview`. `pins` are the pairs of the last preview
 * that the new one must keep.
 */
export const DrawPreviewBody = type({ "pins?": drawPairs }).onUndeclaredKey("reject");
export type DrawPreviewBody = typeof DrawPreviewBody.infer;

/**
 * The answer of `POST /api/exchanges/:id/draw/preview`: the pairs of one random valid draw,
 * which nothing saved. With the hold-to-view list this is the only answer of the API that
 * names pairs, and only the organizer gets it.
 */
export const DrawPreview = type({ pairs: type({ santa: "string", recipient: "string" }).array() });
export type DrawPreview = typeof DrawPreview.infer;

/**
 * The 409 answer of the draw route and of the preview route when the pairs or the pins of the
 * request no longer fit the members or the rules: the client asks for a new preview.
 */
export const StalePreview = type({ message: "string", stalePreview: "boolean" });
export type StalePreview = typeof StalePreview.infer;

/** The 409 answer of the draw route when a Santa opened their match of the current draw. */
export const DrawNeedsConfirmation = type({
  message: "string",
  needsConfirmation: "boolean",
});
export type DrawNeedsConfirmation = typeof DrawNeedsConfirmation.infer;

/**
 * The answer of the two changes after the draw: `DELETE /api/exchanges/:id/members/:memberId`
 * and `POST /api/exchanges/:id/members/:memberId/add-to-draw`. It says that the change is
 * saved, and whether the mail to the person who joined the draw failed (always false for a
 * removal). It says nothing about the Santas whose person changed, neither their count nor
 * whether their mails went out: both depend on the pairs, and only the hold-to-view list may
 * say anything about the pairs. Those mails go after the answer.
 */
export const AfterDrawAnswer = type({
  ok: "boolean",
  mailFailed: "boolean",
});
export type AfterDrawAnswer = typeof AfterDrawAnswer.infer;

/**
 * The 409 answer of a change after the draw when the exclusion pairs leave no repair: the
 * organizer must draw again for everyone.
 */
export const NeedsNewDraw = type({
  message: "string",
  needsNewDraw: "boolean",
});
export type NeedsNewDraw = typeof NeedsNewDraw.infer;

/** One member of a pair, as the organizer reads the assignments. */
export const PairMember = type({ memberId: "string", displayName: "string" });
export type PairMember = typeof PairMember.infer;

/**
 * One assignment as the organizer reads it. This is the only answer of the API that names
 * the person another Santa buys for: it lives behind the hold-to-view control.
 */
export const AssignmentPair = type({
  santa: PairMember,
  recipient: PairMember,
  revealedAt: "string | null",
  giftStatus: "'idea' | 'bought' | 'wrapped'",
});
export type AssignmentPair = typeof AssignmentPair.infer;

/** The answer of `GET /api/exchanges/:id/assignments`: all the pairs of the current draw. */
export const AssignmentsAnswer = type({
  draw: type({ id: "string", createdAt: "string" }).or("null"),
  assignments: AssignmentPair.array(),
});
export type AssignmentsAnswer = typeof AssignmentsAnswer.infer;

/** The person a Santa buys for, with the fields their Santa needs. */
export const Recipient = type({
  memberId: "string",
  displayName: "string",
  avatarColor: "string",
  avatarCharacter: shownCharacter,
  hints: "string[]",
  pleaseNo: "string",
});
export type Recipient = typeof Recipient.infer;

/**
 * The assignment of the person who asks. The name of the person is in the answer before
 * the reveal is recorded: the client needs it for the reveal and hides it until the box
 * is open.
 */
export const MyAssignment = type({
  recipient: Recipient,
  revealedAt: "string | null",
  giftStatus: "'idea' | 'bought' | 'wrapped'",
});
export type MyAssignment = typeof MyAssignment.infer;

/** The answer of `GET /api/exchanges/:id/my-assignment`. */
export const MyAssignmentAnswer = type({ assignment: MyAssignment.or("null") });
export type MyAssignmentAnswer = typeof MyAssignmentAnswer.infer;
