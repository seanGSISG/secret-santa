import { type } from "arktype";
import { Recipient } from "./draw";
import { Idea } from "./idea";

/**
 * The body of `PUT /api/exchanges/:id/my-assignment/gift-status`. The gift status only moves
 * forward (`idea` to `bought` to `wrapped`), so `idea` is never accepted as a target.
 */
export const UpdateGiftStatusBody = type({
  status: "'bought' | 'wrapped'",
}).onUndeclaredKey("reject");
export type UpdateGiftStatusBody = typeof UpdateGiftStatusBody.infer;

/** The answer of `PUT /api/exchanges/:id/my-assignment/gift-status`. */
export const GiftStatusAnswer = type({
  giftStatus: "'idea' | 'bought' | 'wrapped'",
});
export type GiftStatusAnswer = typeof GiftStatusAnswer.infer;

/**
 * The answer of `GET /api/exchanges/:id/person/ideas`: the person a Santa buys for and their
 * wishlist ideas, ordered with the top pick first and then by rank.
 */
export const PersonIdeasAnswer = type({
  person: Recipient,
  ideas: Idea.array(),
  topPickFirst: "boolean",
});
export type PersonIdeasAnswer = typeof PersonIdeasAnswer.infer;

/** The answer of `POST /api/ideas/:id/bought` and `DELETE /api/ideas/:id/bought`. */
export const IdeaBoughtAnswer = type({
  ok: "boolean",
  bought: "boolean",
});
export type IdeaBoughtAnswer = typeof IdeaBoughtAnswer.infer;

/** The answer of `GET /api/exchanges/:id/progress`: counts only, never names or pairs. */
export const ExchangeProgress = type({
  members: "number",
  opened: "number",
  giftsBought: "number",
  giftsWrapped: "number",
  wishlistsStarted: "number",
  ideasBought: "number",
});
export type ExchangeProgress = typeof ExchangeProgress.infer;
