import type { Messages } from "./en";

/**
 * The German texts of the API, in the informal "du", with the words of the app: Wichtel (Secret
 * Santa), Wichtelkind (the person a Santa buys for), Los (match), Wichtelrunde (exchange), Orga
 * (organizer), Elfenpost (Elf Mail), and Auflösung (The Reveal). No text names the person a
 * Santa buys for (the secrecy rule).
 */
export const de: Messages = {
  intl: "de-DE",

  errors: {
    noRoute: "Unter dieser Adresse gibt es keine Route.",
    serverError: "Die API konnte die Anfrage nicht verarbeiten.",
    // The summary of the schema library is English: name the refused fields instead.
    invalidBody: (_summary, fields) =>
      fields.length === 0
        ? "Die Anfrage enthält ungültige Angaben. Prüfe deine Eingaben."
        : `Die Anfrage enthält ungültige Angaben (${fields.join(", ")}). Prüfe deine Eingaben.`,
    refused: (_message, status) =>
      status === 400 ? "Die Anfrage ist ungültig." : "Die Anfrage konnte nicht verarbeitet werden.",
    notSignedIn: "Fordere zuerst einen Anmeldelink an.",
    noExchange: "Unter dieser Adresse gibt es keine Wichtelrunde.",
    organizerOnly: "Das kann nur die Orga.",
    ended: "Diese Wichtelrunde ist beendet.",
    noDraw: "Die Auslosung hat noch nicht stattgefunden.",
    changed: "Die Wichtelrunde hat sich geändert. Lade die Seite neu.",
    partyStarted: "Die Feier hat schon begonnen.",
    personNotAccepted: "Diese Person hat die Einladung noch nicht angenommen.",
    inDrawAlready: "Diese Person ist schon in der Auslosung.",
    tooFewToRemove:
      "Eine Auslosung braucht mindestens zwei Personen. Füge eine weitere Person hinzu, bevor du diese entfernst.",
    noPlace: "Die Ausschlüsse lassen keinen Platz für diese Person. Lose für alle neu aus.",
    noWayToClose:
      "Die Ausschlüsse lassen keinen Weg, die Lücke dieser Person zu schließen. Lose für alle neu aus.",
    tooManyLinks:
      "Es wurden zu viele Anmeldelinks angefordert. Warte ein paar Minuten und versuch es nochmal.",
    // The message of the library is English, so the German answer leaves it out.
    invalidEmail: () => "Diese E-Mail-Adresse ist ungültig.",
    getOnly: "Öffne den Link in einem Browser; diese Adresse antwortet nur auf GET.",
    avatarsSignIn: "Melde dich an, um die Avatare zu sehen.",
    noAvatar: "Es gibt keinen Avatar mit diesem Namen.",
    acceptFirst: "Nimm zuerst deine Einladung zur Wichtelrunde an.",
    noIdea: "Unter dieser Adresse gibt es keine Idee.",
    rankConflict: "Eine andere Änderung hat dieselbe Position getroffen. Versuch es nochmal.",
    badRankList: "Sende jede deiner Ideen genau einmal, in der neuen Reihenfolge.",
    tooMany: "Das ist viel in einer Minute. Warte kurz und versuch es nochmal.",
    textIdeaNoLink: "Eine Text-Idee hat keinen Link.",
    textIdeaNoPicture: "Eine Text-Idee hat kein Bild.",
    confirmNewDraw: "Ein Wichtel hat sein Los geöffnet. Bestätige, dass du neu auslosen willst.",
    confirmAfterChange:
      "Nach der Auslosung wurde eine Person entfernt oder hinzugefügt. Bestätige, dass du neu auslosen willst.",
    keepOrganizer: "Eine Wichtelrunde braucht ihre Orga. Niemand kann sie entfernen.",
    tooFewDraws: "Die Regeln lassen zu wenige gültige Auslosungen zu. Entferne einen Ausschluss.",
    stalePreview:
      "Die Personen oder die Regeln haben sich seit dieser Vorschau geändert. Lose neu aus, um eine neue zu sehen.",
    pinsBlocked: (pairs) =>
      `Keine Auslosung behält diese angehefteten Paare: ${pairs
        .map((pair) => `${pair.santa} beschenkt ${pair.recipient}`)
        .join(", ")}. Löse eines davon.`,
    forwardOnly: "Der Geschenkstatus geht nur vorwärts.",
    matchChanged: "Dein Los hat sich geändert. Lade die Seite neu.",
    elfMailClosed: "Die Elfenpost wurde geschlossen, als die Wichtelrunde endete.",
    startedFresh: "Die Elfenpost beginnt von vorn. Lade die Seite neu.",
    guessed: "Für diesen Hinweis hast du schon getippt.",
    notAMember: "Wähle eine Person dieser Wichtelrunde außer dir.",
    revealNotYet: "Die Auflösung öffnet, wenn die Wichtelrunde endet.",
    notInDraw: "Du warst nicht in der Auslosung, daher hat die Auflösung nichts für dich.",
    fillProfile: "Fülle zuerst dein Profil aus.",
    signInBeforeProfile: "Fordere zuerst einen Anmeldelink an, dann fülle das Profil aus.",
    drawnAlready: "Es wurde schon ausgelost. Bis zur Feier kann sich nichts mehr ändern.",
    oldInvite: "Diese Einladung ist alt oder falsch. Frag nach einer neuen.",
    wrongAddress: "Diese Einladung ist für eine andere Adresse. Frag deine Orga nach einer neuen.",
    drawInPast: "Wähle einen Zeitpunkt der Auslosung in der Zukunft.",
    partyInPast: "Wähle ein Datum der Feier in der Zukunft.",
    drawAfterParty: "Wähle einen Zeitpunkt der Auslosung vor der Feier.",
    namedOrganizersOnly:
      "Auf dieser Seite können nur die genannten Orgas eine Wichtelrunde erstellen. Frag deine Orga nach einem Einladungslink.",
    namedOrganizersInvite: "Auf dieser Seite können nur die genannten Orgas einladen.",
    coveredByPair: "Diese beiden ziehen sich schon nie gegenseitig. Diese Regel deckt das hier ab.",
    oneWayExists:
      "Zwischen diesen beiden gibt es eine Regel in eine Richtung. Entferne sie zuerst, dann füge „Nie gegenseitig“ hinzu.",
    joinedAlready:
      "Diese Person ist beigetreten. Nur sie selbst kann ihren Namen und Avatar ändern.",
    acceptedAlready: "Diese Person hat schon angenommen.",
    memberLimit: (limit) => `Eine Wichtelrunde hat höchstens ${limit} Mitglieder.`,
    notMemberOfExchange: "Eine dieser Personen ist kein Mitglied der Wichtelrunde.",

    drawCheck: {
      unnamed: (emails) =>
        `Gib ${emails.length === 1 ? "dieser Person" : "diesen Personen"} vor der Auslosung einen Namen: ${emails.join(", ")}.`,
      tooFew: "Eine Auslosung braucht mindestens zwei Personen. Lade zuerst eine Person ein.",
      noRecipient: (names) =>
        `Diese Personen haben niemanden zum Beschenken, weil die Regeln ihnen alle anderen wegnehmen: ${names.join(", ")}.`,
      impossible: (rules) =>
        `Die Regeln machen eine Auslosung unmöglich. Entferne mindestens eine dieser Regeln: ${rules.join(", ")}.`,
      ruleOneWay: (santa, person) => `${santa} darf ${person} nicht ziehen`,
      rulePair: (a, b) => `${a} und ${b}`,
    },
  },

  mail: {
    ignore: "Wenn du diese E-Mail nicht erwartet hast, kannst du sie ignorieren.",
    pictures: {
      scene: "Ein rotes Geschenk mit goldener Schleife im Schnee bei Nacht",
      box: "Ein rotes Geschenk mit goldener Schleife im Schnee bei Nacht",
      glow: "Ein Geschenk im Schnee. Der Deckel ist ein wenig offen, und Licht kommt heraus.",
    },

    signIn: {
      subject: "Bei Secret Santa anmelden",
      expiry: "Der Link funktioniert einmal und läuft nach 15 Minuten ab.",
      button: "Anmelden",
      ignore: "Wenn du ihn nicht angefordert hast, kannst du diese E-Mail ignorieren.",
      textOpen: "Öffne diesen Link, um dich bei Secret Santa anzumelden.",
      textExpiry: "Er funktioniert einmal und läuft nach 15 Minuten ab.",
    },

    invite: {
      subject: (exchange) => `Du bist zu ${exchange} eingeladen`,
      preview: (organizer, budget, party) =>
        `${organizer} lädt dich zum Wichteln ein. Budget ${budget}.${
          party === undefined ? "" : ` Feier am ${party}.`
        }`,
      lead: (organizer) => `${organizer} lädt dich ein zu`,
      budget: "Budget",
      party: "Feier",
      button: "Der Wichtelrunde beitreten",
      signIn: "Melde dich mit der Adresse dieser E-Mail an, um beizutreten.",
      textLead: (organizer, exchange) =>
        `${organizer} lädt dich zur Wichtelrunde „${exchange}“ ein.`,
      textOpen:
        "Öffne diesen Link, um der Wichtelrunde beizutreten. Er funktioniert nur für die Adresse dieser E-Mail.",
      hour12: false,
      /** `24. Dez., 18 Uhr MEZ`, oder `24. Dez., 18:30 Uhr MEZ`. */
      partyMoment: (part) =>
        `${part.day}. ${part.month}, ${part.hour}${part.minute === "00" ? "" : `:${part.minute}`} Uhr ${part.timeZoneName}`,
    },

    matchReady: {
      title: "Dein Los ist bereit",
      body: "Öffne die App, wenn du allein bist, um es zu sehen.",
      button: "App öffnen",
      textLead: "Dein Wichtel-Los ist bereit.",
      textOpen: "Öffne die App, wenn du allein bist, um es zu sehen:",
    },

    matchChanged: {
      title: "Dein Los hat sich geändert",
      preview: "Öffne die App, wenn du allein bist, um dein neues Los zu sehen.",
      body: "Die Orga hat geändert, wer mitmacht, und dein Wichtel-Los hat sich geändert. Öffne die App, wenn du allein bist, um dein neues Los zu sehen.",
      button: "App öffnen",
      textLead: "Die Orga hat geändert, wer mitmacht, und dein Wichtel-Los hat sich geändert.",
      textOpen: "Öffne die App, wenn du allein bist, um dein neues Los zu sehen:",
    },

    note: {
      fromSanta: {
        title: "Dein Wichtel hat dir geschrieben",
        body: "Dein Wichtel hat dir in der Elfenpost geschrieben.",
      },
      fromPerson: {
        title: "Dein Wichtelkind hat dir geschrieben",
        body: "Die Person, die du beschenkst, hat dir in der Elfenpost geschrieben.",
      },
      button: "In der Elfenpost lesen",
      textOpen: "Öffne die App, um es zu lesen:",
    },
  },
};
