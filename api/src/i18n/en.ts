/**
 * The English texts of the API: the reference catalog. Every other language has the same shape
 * (`Messages`), so a missing text fails the type check. `errors` are the messages of the
 * answers, written for the person who reads them in the app; `mail` are the texts of the mails.
 * No text names the person a Santa buys for (the secrecy rule).
 */
export const en = {
  /** The locale of `Intl` for the dates and the amounts. */
  intl: "en-US",

  errors: {
    noRoute: "There is no route at this address.",
    serverError: "The API could not process the request.",
    /**
     * A body that its schema refuses. `summary` is the English text of the schema library;
     * `fields` are the paths of the refused fields (`budgetMinor`, `hints[0]`), for a language
     * that cannot use that text.
     */
    invalidBody: (summary: string, _fields: readonly string[]) => summary,
    /** A request that Hono refused before a route (a body that is not JSON): its own message. */
    refused: (message: string, _status: number) => message,
    notSignedIn: "Ask for a sign-in link first.",
    noExchange: "There is no exchange at this address.",
    organizerOnly: "Only the organizer can do that.",
    ended: "This exchange ended.",
    noDraw: "The draw has not happened yet.",
    changed: "The exchange changed. Ask for the page again.",
    partyStarted: "The party has started.",
    personNotAccepted: "This person has not accepted the invite yet.",
    inDrawAlready: "This person is in the draw already.",
    tooFewToRemove:
      "A draw needs at least two people. Add another person before you remove this one.",
    noPlace: "The exclusions leave no place for this person. Draw again for everyone.",
    noWayToClose:
      "The exclusions leave no way to close the gap that this person leaves. Draw again for everyone.",
    tooManyLinks: "Too many sign-in links were asked for. Wait a few minutes and try again.",
    /** The library refused the address: its own message when it has one. */
    invalidEmail: (libraryMessage: string | undefined) =>
      libraryMessage ?? "That email address is not valid.",
    getOnly: "Open the link with a browser; this address answers GET only.",
    avatarsSignIn: "Sign in to see the avatars.",
    noAvatar: "There is no avatar with this name.",
    acceptFirst: "Accept your invite to the exchange first.",
    noIdea: "There is no idea at this address.",
    rankConflict: "Another change hit the same rank. Try again.",
    badRankList: "Send every one of your ideas, each once, in the new order.",
    tooMany: "That is a lot in one minute. Wait a moment and try again.",
    textIdeaNoLink: "A text idea has no link.",
    textIdeaNoPicture: "A text idea has no picture.",
    confirmNewDraw: "A Santa opened their match. Confirm that you want a new draw.",
    confirmAfterChange:
      "A person was removed or added after the draw. Confirm that you want a new draw.",
    keepOrganizer: "An exchange needs its organizer. Nobody can remove them.",
    tooFewDraws: "The rules leave too few valid draws. Remove an exclusion.",
    stalePreview:
      "The people or the rules changed since this preview. Draw again to see a new one.",
    /** The pinned pairs that no draw keeps, as "Santa gives to person". */
    pinsBlocked: (pairs: readonly { santa: string; recipient: string }[]) =>
      `No draw keeps these pinned pairs: ${pairs
        .map((pair) => `${pair.santa} gives to ${pair.recipient}`)
        .join(", ")}. Unpin one.`,
    forwardOnly: "The gift status only moves forward.",
    matchChanged: "Your match changed. Ask for the page again.",
    elfMailClosed: "Elf Mail closed when the exchange ended.",
    /**
     * The one answer to a write for a thread that is not the writer's current one. Elf Mail
     * starts fresh for everyone after any change of the draw, so it names no change of a pair.
     */
    startedFresh: "Elf Mail started fresh. Ask for the page again.",
    guessed: "You already guessed for this clue.",
    notAMember: "Choose a person of this exchange other than you.",
    revealNotYet: "The Reveal opens when the exchange ends.",
    notInDraw: "You were not in the draw, so The Reveal has nothing for you.",
    fillProfile: "Fill your profile first.",
    signInBeforeProfile: "Ask for a sign-in link first, then fill the profile.",
    drawnAlready: "The draw was made already. Nothing can change until the party.",
    oldInvite: "This invite is old or wrong. Ask for a new one.",
    wrongAddress: "This invite is for another address. Ask the organizer for a new invite.",
    drawInPast: "Choose a draw time in the future.",
    partyInPast: "Choose a party date in the future.",
    drawAfterParty: "Choose a draw time before the party.",
    namedOrganizersOnly:
      "On this site only the named organizers can create an exchange. Ask your organizer for an invite link.",
    namedOrganizersInvite: "On this site only the named organizers can send invites.",
    coveredByPair: "These two never draw each other already. That rule covers this one.",
    oneWayExists:
      'A one-way rule between these two exists. Remove it first, then add "Never each other".',
    joinedAlready: "This person joined. Only they can change their name and avatar.",
    acceptedAlready: "This person accepted already.",
    memberLimit: (limit: number) => `An exchange has at most ${limit} members.`,
    notMemberOfExchange: "One of these people is not a member of the exchange.",

    /** Why the draw is not possible, in words for the organizer. They name people, never ids. */
    drawCheck: {
      unnamed: (emails: readonly string[]) =>
        `Give ${emails.length === 1 ? "this person" : "these people"} a name before the draw: ${emails.join(", ")}.`,
      tooFew: "A draw needs at least two people. Invite a person first.",
      noRecipient: (names: readonly string[]) =>
        `These people have nobody to give to, because the rules take everyone else away from them: ${names.join(", ")}.`,
      impossible: (rules: readonly string[]) =>
        `The rules make a draw impossible. Remove at least one of these rules: ${rules.join(", ")}.`,
      ruleOneWay: (santa: string, person: string) => `${santa} can't draw ${person}`,
      rulePair: (a: string, b: string) => `${a} and ${b}`,
    },
  },

  mail: {
    /** The last line of a mail that its reader did not ask for. */
    ignore: "If you did not expect this mail, you can ignore it.",
    /** The text of each picture, for a mail program that blocks the pictures. */
    pictures: {
      scene: "A red gift box with a gold bow, in the snow at night",
      box: "A red gift box with a gold bow, in the snow at night",
      glow: "A gift box in the snow. The lid is open a little, and light comes out.",
    },

    signIn: {
      subject: "Sign in to Secret Santa",
      expiry: "The link works one time and stops working after 15 minutes.",
      button: "Sign in",
      ignore: "If you did not ask for it, you can ignore this mail.",
      textOpen: "Open this link to sign in to Secret Santa.",
      textExpiry: "It works one time and stops working after 15 minutes.",
    },

    invite: {
      subject: (exchange: string) => `You are invited to ${exchange}`,
      preview: (organizer: string, budget: string, party: string | undefined) =>
        `${organizer} invites you to a Secret Santa exchange. Budget ${budget}.${
          party === undefined ? "" : ` Party on ${party}.`
        }`,
      lead: (organizer: string) => `${organizer} invites you to`,
      budget: "Budget",
      party: "Party",
      button: "Join the exchange",
      signIn: "Sign in with the address of this mail to join.",
      textLead: (organizer: string, exchange: string) =>
        `${organizer} invites you to the Secret Santa exchange "${exchange}".`,
      textOpen: "Open this link to join the exchange. It works for the address of this mail only.",
      /** Whether the party time has am and pm. */
      hour12: true,
      /**
       * The party time from the parts of `Intl` in the zone of the organizer, with the name of
       * the zone: `Dec 24, 6 pm CST`, or `Dec 24, 6:30 pm GMT+1`.
       */
      partyMoment: (part: PartyParts) =>
        `${part.month} ${part.day}, ${part.hour}${part.minute === "00" ? "" : `:${part.minute}`} ${part.dayPeriod.toLowerCase()} ${part.timeZoneName}`,
    },

    matchReady: {
      title: "Your match is ready",
      body: "Open the app to see it when you are alone.",
      button: "Open the app",
      textLead: "Your Secret Santa match is ready.",
      textOpen: "Open the app to see it when you are alone:",
    },

    matchChanged: {
      title: "Your match changed",
      preview: "Open the app to see your new match when you are alone.",
      body: "The organizer changed who takes part, and your Secret Santa match changed. Open the app to see your new match when you are alone.",
      button: "Open the app",
      textLead: "The organizer changed who takes part, and your Secret Santa match changed.",
      textOpen: "Open the app to see your new match when you are alone:",
    },

    /** The mail of a new Elf Mail note. It names nobody, and the note stays out of it. */
    note: {
      fromSanta: {
        title: "Your Secret Santa sent you a note",
        body: "Your Secret Santa wrote to you in Elf Mail.",
      },
      fromPerson: {
        title: "Your person sent you a note",
        body: "The person you buy for wrote to you in Elf Mail.",
      },
      button: "Read it in Elf Mail",
      textOpen: "Open the app to read it:",
    },
  },
};

/** The parts of a party time that `Intl.DateTimeFormat` gives, by their type. */
export type PartyParts = Record<
  "month" | "day" | "hour" | "minute" | "dayPeriod" | "timeZoneName",
  string
>;

/** The shape of a catalog: every language has each text of the English one. */
export type Messages = typeof en;
