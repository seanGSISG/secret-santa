import { type } from "arktype";
import { hasControlCharacter, textLine } from "./auth";

/**
 * An `https` address that a person pastes: no user information, no backslash, no control
 * character, at most `max` characters. The fetch of a link adds its own rules (a name, not
 * an address; a public address); this is the check that every address of the API shares.
 */
const httpsUrl = (max: number) =>
  type.string.atMostLength(max).narrow((value, ctx) => {
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      return ctx.mustBe("an https address");
    }
    const plainAddress =
      parsed.protocol === "https:" && parsed.username === "" && parsed.password === "";
    return (
      (plainAddress && !value.includes("\\") && !hasControlCharacter(value)) ||
      ctx.mustBe("an https address")
    );
  });

/** A uuid in the canonical lower-case form. */
const uuid = type.string.narrow(
  (value, ctx) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value) ||
    ctx.mustBe("an id"),
);

/** The body of `POST /api/link-preview`: the address of a shop page. */
export const LinkPreviewBody = type({ url: httpsUrl(2000) }).onUndeclaredKey("reject");
export type LinkPreviewBody = typeof LinkPreviewBody.infer;

/**
 * The answer of `POST /api/link-preview`, always with status 200: what the page gave, and
 * `null` for each value that it did not. `reason` says why the page was not read; the
 * person can save the idea in every case and type the title.
 */
export const LinkPreview = type({
  title: "string | null",
  imageUrl: "string | null",
  priceText: "string | null",
  reason: "null | 'timeout' | 'unreachable' | 'blocked' | 'not-html'",
});
export type LinkPreview = typeof LinkPreview.infer;

/**
 * The body of `POST /api/exchanges/:id/ideas`. A link idea needs its address, a text idea
 * must not have one. The rank is the last; the top pick starts clear.
 */
export const CreateIdeaBody = type({
  kind: "'link' | 'text'",
  title: textLine(1, 120),
  "url?": httpsUrl(2000),
  "imageUrl?": httpsUrl(2000),
  "priceText?": textLine(0, 40),
  "note?": textLine(0, 200),
})
  .onUndeclaredKey("reject")
  .narrow((value, ctx) => {
    if (value.kind === "link" && value.url === undefined) {
      return ctx.mustBe("an address for an idea that comes from a link");
    }
    if (value.kind === "text" && value.url !== undefined) {
      return ctx.mustBe("no address for an idea in plain text");
    }
    return true;
  });
export type CreateIdeaBody = typeof CreateIdeaBody.infer;

/**
 * The body of `PATCH /api/ideas/:id`. At least one field must be there. The kind never
 * changes, so `url` is an address or nothing: a link idea cannot become a text idea.
 * `imageUrl: null` clears the picture: a new link without a picture sends it.
 */
export const UpdateIdeaBody = type({
  "title?": textLine(1, 120),
  "url?": httpsUrl(2000),
  "imageUrl?": httpsUrl(2000).or("null"),
  "priceText?": textLine(0, 40),
  "note?": textLine(0, 200),
  "topPick?": "boolean",
})
  .onUndeclaredKey("reject")
  .narrow((value, ctx) =>
    Object.keys(value).length > 0
      ? true
      : ctx.reject({ message: "Send at least one field to change." }),
  );
export type UpdateIdeaBody = typeof UpdateIdeaBody.infer;

/**
 * The body of `PUT /api/exchanges/:id/ideas/rank`: every idea of the person, once, in the
 * new order. An idea of another person, a missing idea, or a repeated id makes it invalid.
 */
export const RankIdeasBody = type({ ids: uuid.array() }).onUndeclaredKey("reject");
export type RankIdeasBody = typeof RankIdeasBody.infer;

/** One idea as a client reads it. `bought` comes with the list of the person only. */
export const Idea = type({
  id: "string",
  kind: "'link' | 'text'",
  title: "string",
  url: "string | null",
  imageUrl: "string | null",
  priceText: "string | null",
  note: "string",
  rank: "number",
  topPick: "boolean",
  bought: "boolean",
  createdAt: "string",
});
export type Idea = typeof Idea.infer;

/** The answer of `POST /api/exchanges/:id/ideas` and of `PATCH /api/ideas/:id`. */
export const IdeaAnswer = type({ idea: Idea });
export type IdeaAnswer = typeof IdeaAnswer.infer;

/** The answer of `GET /api/exchanges/:id/ideas/mine`: the ideas of the person by rank. */
export const MyIdeasAnswer = type({ ideas: Idea.array(), boughtCount: "number" });
export type MyIdeasAnswer = typeof MyIdeasAnswer.infer;

/** The answer of `PUT /api/exchanges/:id/ideas/rank`: the ideas in the new order. */
export const IdeaListAnswer = type({ ideas: Idea.array() });
export type IdeaListAnswer = typeof IdeaListAnswer.infer;
