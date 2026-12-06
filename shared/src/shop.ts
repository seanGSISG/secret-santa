import { type } from "arktype";
import { Recipient } from "./draw";
import { uuid } from "./exchange";
import { Idea } from "./idea";

/**
 * The body of `PUT /api/exchanges/:id/my-assignment/gift-status`. The gift status only moves
 * forward (`idea` to `bought` to `wrapped`), so `idea` is never accepted as a target.
 * `recipientMemberId` is the member id of the person that the screen of the Santa shows: when
 * the person of the Santa changed since the screen loaded, the API answers 409 and writes
 * nothing. Optional, so that a screen loaded before this rule still works; the web app
 * always sends it.
 */
export const UpdateGiftStatusBody = type({
  status: "'bought' | 'wrapped'",
  "recipientMemberId?": uuid,
}).onUndeclaredKey("reject");
export type UpdateGiftStatusBody = typeof UpdateGiftStatusBody.infer;

/**
 * The query of `POST` and `DELETE /api/ideas/:id/bought`: `recipient` is the member id of the
 * person that the screen of the Santa shows. When the person of the Santa changed since the
 * screen loaded (a person removed or added after the draw, or a new draw), the API answers 409.
 * Optional, so that a screen loaded before this rule still works; the web app always sends it.
 */
export const IdeaBoughtQuery = type({
  "recipient?": uuid,
}).onUndeclaredKey("reject");
export type IdeaBoughtQuery = typeof IdeaBoughtQuery.infer;

/** The answer of `PUT /api/exchanges/:id/my-assignment/gift-status`. */
export const GiftStatusAnswer = type({
  giftStatus: "'bought' | 'wrapped'",
});
export type GiftStatusAnswer = typeof GiftStatusAnswer.infer;

/**
 * One idea as the Santa of its owner reads it. `boughtBefore` is true when the bought mark is
 * older than the Santa's current match: a Santa before them made it, and it changed after a
 * person was removed or added (ticket 19). The owner never reads this field.
 */
export const SantaIdea = Idea.and({ boughtBefore: "boolean" });
export type SantaIdea = typeof SantaIdea.infer;

/**
 * The answer of `GET /api/exchanges/:id/person/ideas`: the person a Santa buys for and their
 * wishlist ideas, ordered with the top pick first and then by rank.
 */
export const PersonIdeasAnswer = type({
  person: Recipient,
  ideas: SantaIdea.array(),
});
export type PersonIdeasAnswer = typeof PersonIdeasAnswer.infer;

/** The answer of `POST /api/ideas/:id/bought` and `DELETE /api/ideas/:id/bought`. */
export const IdeaBoughtAnswer = type({
  ok: "true",
  bought: "boolean",
});
export type IdeaBoughtAnswer = typeof IdeaBoughtAnswer.infer;

/**
 * The answer of `GET /api/exchanges/:id/progress`: counts only, never names or pairs. `members`
 * counts the accepted members, `invited` the members who have not accepted, `inDraw` the Santas
 * of the current draw, and `opened` the Santas of the current draw who opened their match.
 * `giftsBought` counts the gifts bought or wrapped (a wrapped gift was bought first), and
 * `giftsWrapped` the wrapped ones. Every screen shows these two as they are.
 */
export const ExchangeProgress = type({
  members: "number",
  invited: "number",
  inDraw: "number",
  opened: "number",
  giftsBought: "number",
  giftsWrapped: "number",
  wishlistsStarted: "number",
  ideasBought: "number",
});
export type ExchangeProgress = typeof ExchangeProgress.infer;
