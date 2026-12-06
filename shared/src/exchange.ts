import { type } from "arktype";
import { avatarColor, emailAddress, textLine } from "./auth";
import { shownCharacter } from "./avatars";

/** The name of an exchange. */
const exchangeName = type("1 <= string <= 60");

/** The budget in minor units of the currency (cents for USD or EUR). */
const budgetMinor = type("number.integer").narrow(
  (value, ctx) => (value >= 1 && value <= 1_000_000) || ctx.mustBe("an amount from 1 to 1000000"),
);

/** A three-letter currency code in capitals, for example EUR or USD. */
const currency = type.string.narrow(
  (value, ctx) => /^[A-Z]{3}$/.test(value) || ctx.mustBe("three capital letters"),
);

/**
 * A date and time as ISO 8601 with an offset, for example `2026-12-05T20:00:00+01:00`. The
 * value stays a string in the body; the API stores the moment it names.
 */
const dateTime = type.string.narrow((value, ctx) => {
  const wellFormed = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(
    value,
  );
  return (
    (wellFormed && !Number.isNaN(Date.parse(value))) || ctx.mustBe("a date and time with an offset")
  );
});

/** A uuid in the canonical lower-case form: the id of a member. */
export const uuid = type.string.narrow(
  (value, ctx) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value) ||
    ctx.mustBe("an id of the exchange"),
);

/** The body of `POST /api/exchanges`: the organizer creates an exchange. */
export const CreateExchangeBody = type({
  name: exchangeName,
  budgetMinor,
  currency,
  partyAt: dateTime,
}).onUndeclaredKey("reject");
export type CreateExchangeBody = typeof CreateExchangeBody.infer;

/**
 * The body of `PATCH /api/exchanges/:id`. Every field is optional, but at least one must be
 * there — an empty body changes nothing, so it answers 400; `drawAt` also accepts `null`, which
 * removes the draw time.
 */
export const UpdateExchangeBody = type({
  "name?": exchangeName,
  "budgetMinor?": budgetMinor,
  "currency?": currency,
  "partyAt?": dateTime,
  "drawAt?": dateTime.or(type("null")),
})
  .onUndeclaredKey("reject")
  .narrow((value, ctx) =>
    Object.keys(value).length > 0
      ? true
      : ctx.reject({ message: "Send at least one field to change." }),
  );
export type UpdateExchangeBody = typeof UpdateExchangeBody.infer;

/**
 * The name of a time zone, for example `Europe/Berlin`: the zone of the browser of the organizer.
 * The invite mail shows the party time in it. The API stores a moment and no zone, so without
 * this name the mail leaves the party out. It does the same for a name that the server does not
 * know (a browser can send `Etc/Unknown`): a wrong zone must not stop an invite.
 */
const timeZone = type("string <= 64");

/** The body of `POST /api/exchanges/:id/invites`: 1 to 50 addresses. */
export const InviteMembersBody = type({
  emails: emailAddress.array().atLeastLength(1).atMostLength(50),
  "timeZone?": timeZone,
}).onUndeclaredKey("reject");
export type InviteMembersBody = typeof InviteMembersBody.infer;

/** The body of `POST /api/exchanges/:id/members/:memberId/invite`: the invite mail again. */
export const ResendInviteBody = type({
  "timeZone?": timeZone,
}).onUndeclaredKey("reject");
export type ResendInviteBody = typeof ResendInviteBody.infer;

/**
 * The body of `PATCH /api/exchanges/:id/members/:memberId`: the name, the avatar colour and the
 * character avatar that the organizer gives an invited person. The person is in the draw under
 * this name until they join and write their own profile. `avatarCharacter` is null for the
 * colour and the initial only; a body without it keeps the character that the person has.
 */
export const InvitedMemberBody = type({
  displayName: textLine(1, 40),
  avatarColor,
  "avatarCharacter?": shownCharacter,
}).onUndeclaredKey("reject");
export type InvitedMemberBody = typeof InvitedMemberBody.infer;

/**
 * The body of `POST /api/exchanges/:id/exclusions`: one rule between two members. Without
 * `oneWay` the two never draw each other. With `oneWay`, the Santa `a` never draws `b` (their
 * person of last year), and `b` may still draw `a`.
 */
export const ExclusionBody = type({
  a: uuid,
  b: uuid,
  "oneWay?": "boolean",
})
  .onUndeclaredKey("reject")
  .narrow((value, ctx) => (value.a !== value.b ? true : ctx.mustBe("two different people")));
export type ExclusionBody = typeof ExclusionBody.infer;

/** The body of `POST /api/invites/accept`: the token of a personal invite. */
export const AcceptInviteBody = type({
  token: "30 <= string <= 60",
}).onUndeclaredKey("reject");
export type AcceptInviteBody = typeof AcceptInviteBody.infer;

/**
 * A drawn exchange ends on its own this long after the party, unless the organizer ends it
 * first. The API ends it on the first read of a member after that moment.
 */
export const END_AFTER_PARTY_MS = 24 * 60 * 60 * 1000;

/**
 * One exchange as a client reads it. Every moment is an ISO string. `endedAt` is the moment of
 * the end; it is null until the status is `ended`.
 */
export const Exchange = type({
  id: "string",
  name: "string",
  budgetMinor: "number",
  currency: "string",
  partyAt: "string",
  "drawAt?": "string | null",
  "endedAt?": "string | null",
  status: "'setup' | 'drawn' | 'ended'",
});
export type Exchange = typeof Exchange.infer;

/** One exchange of the list: the name and the role of the person who reads it. */
export const ExchangeSummary = type({
  id: "string",
  name: "string",
  role: "'organizer' | 'participant'",
  status: "'setup' | 'drawn' | 'ended'",
  partyAt: "string",
});
export type ExchangeSummary = typeof ExchangeSummary.infer;

/**
 * One invite that waits for the address of the person who reads the list. `displayName`,
 * `avatarColor` and `avatarCharacter` are what the organizer gave the person (null when they
 * gave none): the first profile of the person starts with them.
 */
export const Invitation = type({
  exchangeId: "string",
  name: "string",
  organizerName: "string",
  "displayName?": "string | null",
  "avatarColor?": "string | null",
  "avatarCharacter?": shownCharacter,
});
export type Invitation = typeof Invitation.infer;

/** The answer of `GET /api/exchanges`: the exchanges of the person and their open invites. */
export const ExchangeList = type({
  exchanges: ExchangeSummary.array(),
  invitations: Invitation.array(),
});
export type ExchangeList = typeof ExchangeList.infer;

/**
 * One member as a client reads them. For a person who was invited and has not accepted yet,
 * `displayName`, `avatarColor` and `avatarCharacter` are the ones that the organizer gave them
 * (null until then), and the other fields of the profile are null. `email` and the statuses (`inDraw`, `invitedAt`,
 * `wishlistStarted`, `opened`) are filled only for the organizer.
 * `inDraw` says whether the member has a match in the current draw: a member with
 * `inDraw: false` after the draw came late, and the organizer can add them to the draw once
 * they accepted.
 * `invitedAt` is the moment of the first invite. `wishlistStarted` says whether the member has
 * an idea, and `opened` whether they opened a box of the current draw. `opened` stays true
 * when a change after the draw gives the member a new person, so that it cannot tell whose
 * person changed. A status never names a second person.
 */
export const Member = type({
  id: "string",
  accepted: "boolean",
  "inDraw?": "boolean",
  "invitedAt?": "string",
  "wishlistStarted?": "boolean",
  "opened?": "boolean",
  "email?": "string | null",
  "displayName?": "string | null",
  "avatarColor?": "string | null",
  "avatarCharacter?": shownCharacter,
  "hints?": "string[] | null",
  "pleaseNo?": "string | null",
});
export type Member = typeof Member.infer;

/**
 * One rule of the draw: the ids of two members of the exchange. Without `oneWay` the two never
 * draw each other; with it, the Santa `a` never draws `b`.
 */
export const Exclusion = type({ id: "string", a: "string", b: "string", "oneWay?": "boolean" });
export type Exclusion = typeof Exclusion.infer;

/**
 * The answer of `GET /api/exchanges/:id/draw-check` and of the `drawCheck` field that the
 * organizer gets with the exchange detail. The message names people, never ids. `accepted` and
 * `invited` count the members who joined and who did not; all of them are in the draw. The
 * reason `unnamed` says that an invited person has no name yet. `blocking` holds the ids of the
 * rules that stand in the way of the draw, when rules do: removing one of them helps.
 */
export const DrawCheck = type({
  ok: "boolean",
  accepted: "number",
  invited: "number",
  "reason?": "string",
  "message?": "string",
  "blocking?": "string[]",
});
export type DrawCheck = typeof DrawCheck.infer;

/**
 * The answer of `GET /api/exchanges/:id`. `you.memberId` is the member id of the person who
 * reads it. The fields after `members` are for the organizer only; a participant never
 * receives them. `drawMailsFailed` counts the "match is ready" mails of the scheduled draw
 * (Draw Night) that did not send, once all of them went out; it is 0 while they go out and for
 * a draw by hand.
 */
export const ExchangeDetail = type({
  exchange: Exchange,
  you: { memberId: "string", role: "'organizer' | 'participant'", accepted: "boolean" },
  members: Member.array(),
  "exclusions?": Exclusion.array(),
  "drawCheck?": DrawCheck,
  "drawMailsFailed?": "number",
});
export type ExchangeDetail = typeof ExchangeDetail.infer;

/** The answer of `POST /api/exchanges/:id/invites`. */
export const InviteMembersAnswer = type({
  invited: type({ email: "string" }).array(),
  alreadyMembers: type({ email: "string" }).array(),
});
export type InviteMembersAnswer = typeof InviteMembersAnswer.infer;

/** The answer of `POST /api/exchanges/:id/members/:memberId/invite-link`. */
export const InviteLink = type({ url: "string" });
export type InviteLink = typeof InviteLink.infer;

/** The answer of `POST /api/invites/accept`. */
export const AcceptedInvite = type({ exchangeId: "string" });
export type AcceptedInvite = typeof AcceptedInvite.infer;

/**
 * The answer of `POST /api/invites/preview` (the body is an `AcceptInviteBody`): what a signed-out
 * person who holds an open invite may read, and nothing more.
 */
export const InvitePreview = type({ exchangeName: "string", organizerName: "string" });
export type InvitePreview = typeof InvitePreview.infer;
