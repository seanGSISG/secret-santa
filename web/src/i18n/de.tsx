import type { Messages } from "./en";

/**
 * The German texts of the app, in the informal "du". The words: Wichtel (Secret Santa),
 * Wichtelkind (the person a Santa buys for), Los (match), Wichtelrunde (exchange), Orga
 * (organizer), Elfenpost (Elf Mail), Auflösung (The Reveal), Losnacht (Draw Night), Tipps
 * (hints), and Hinweise (clues).
 */
export const de: Messages = {
  common: {
    appName: "Secret Santa",
    tryAgain: "Nochmal versuchen",
    signIn: "Anmelden",
    cancel: "Abbrechen",
    close: "Schließen",
    save: "Speichern",
    saving: "Wird gespeichert…",
    remove: "Entfernen",
    back: "Zurück",
    loading: "Wird geladen…",
    aMember: "Ein Mitglied",
    invitedPerson: "Eingeladene Person",
  },

  root: {
    loadFailedTitle: "Die App wurde nicht geladen.",
    loadFailedText: "Prüfe deine Verbindung und versuch es nochmal.",
  },

  notFound: {
    title: "Seite nicht gefunden",
    text: "Der Link ist vielleicht alt oder falsch.",
    goToday: "Zu Heute",
  },

  comingNext: "Diese Ansicht kommt als Nächstes.",

  signIn: {
    enterEmail: "Gib eine E-Mail-Adresse wie du@example.com ein.",
    tooManyTitle: "Zu viele Versuche",
    pausedFor: (email) => <>Wir haben die Anmeldelinks für {email} pausiert.</>,
    tryAfter: (time) => <>Versuch es nach {time} nochmal.</>,
    useAnotherAddress: "Andere E-Mail-Adresse verwenden",
    checkInbox: "Schau in dein Postfach",
    sentTo: (email) => (
      <>
        Wir haben einen Anmeldelink an {email} geschickt. Er funktioniert einmal und läuft nach 15
        Minuten ab.
      </>
    ),
    resendIn: (seconds) => `Erneut senden in ${seconds} s`,
    sending: "Wird gesendet…",
    resend: "E-Mail erneut senden",
    wrongAddress: "Falsche Adresse?",
    useAnother: "Andere E-Mail verwenden",
    oldLinkLabel: "Alter oder falscher Link",
    linkBroken: "Dieser Link funktioniert nicht",
    linkBrokenText: "Der Link ist vielleicht alt oder unvollständig.",
    sendNew: "Neuen Link senden",
    invitedTo: (exchange) => `Du bist zu ${exchange} eingeladen`,
    toAccept: "Melde dich an, um deine Einladung anzunehmen",
    invitedBy: (organizer) => `${organizer} hat dich eingeladen. Melde dich an, um anzunehmen.`,
    send: "Anmeldelink senden",
    email: "E-Mail",
    emailPlaceholder: "du@example.com",
    notSent: "Die E-Mail wurde nicht gesendet",
    notSentText: "Versuch es in einer Minute nochmal.",
  },

  shell: {
    mainNav: "Hauptmenü",
    today: "Heute",
    giftIdeas: "Geschenkideen",
    myWishlist: "Meine Wunschliste",
    elfMail: "Elfenpost",
    theReveal: "Die Auflösung",
    organize: "Organisieren",
  },

  account: {
    menu: "Kontomenü",
    menuOf: (name) => `Kontomenü, ${name}`,
    profile: "Profil",
    signOut: "Abmelden",
  },

  format: {
    dayAtTime: (day, time) => `${day} um ${time}`,
    today: "Heute",
    waitingInvitees: (names) => {
      const [first = "", second = "", third = ""] = names;
      if (names.length === 1) return `${first} hat die Einladung noch nicht angenommen.`;
      if (names.length === 2) {
        return `${first} und ${second} haben die Einladung noch nicht angenommen.`;
      }
      if (names.length === 3) {
        return `${first}, ${second} und ${third} haben die Einladung noch nicht angenommen.`;
      }
      return `${first}, ${second} und ${names.length - 2} weitere haben die Einladung noch nicht angenommen.`;
    },
  },

  drawNight: {
    day: (count) => (count === 1 ? "Tag" : "Tage"),
    hoursUnit: "Std.",
    minutesUnit: "Min.",
    secondsUnit: "s",
    tonightAt: (time) => `Heute Abend um ${time}`,
    todayAt: (time) => `Heute um ${time}`,
    tomorrowAt: (time) => `Morgen um ${time}`,
    waitingCount: (invited, accepted) => {
      if (invited === 1) return "1 Person hat noch nicht angenommen.";
      if (invited > 1) return `${invited} Personen haben noch nicht angenommen.`;
      return accepted === 1 ? "1 Person ist dabei." : `Alle ${accepted} Personen sind dabei.`;
    },
    label: "Losnacht",
    drawWasOn: (day) => `Gelost wurde am ${day}`,
    inMinutes: (count) => `In ${count} ${count === 1 ? "Minute" : "Minuten"}`,
    inHours: (count) => `In ${count} ${count === 1 ? "Stunde" : "Stunden"}`,
    inDays: (count) => `In ${count} ${count === 1 ? "Tag" : "Tagen"}`,
    chooseDateAndTime: "Wähle ein Datum und eine Uhrzeit.",
    chooseFuture: "Wähle eine Uhrzeit in der Zukunft.",
    chooseBeforeParty: "Wähle eine Uhrzeit vor der Feier.",
  },

  organizeFormat: {
    waitingHeadline: (names) => {
      const [first = "", second = ""] = names;
      if (names.length === 1) return `${first} hat noch nicht angenommen`;
      if (names.length === 2) return `${first} und ${second} haben noch nicht angenommen`;
      const rest = names.length - 2;
      return `${first}, ${second} und ${rest} ${rest === 1 ? "weitere Person" : "weitere"} haben noch nicht angenommen`;
    },
    inDraw: (total, waiting) => {
      const all = `${total} in der Auslosung.`;
      if (waiting === 0) return all;
      return waiting === 1
        ? `${all} Die 1 Person, die noch nicht beigetreten ist, sieht ihr Los, sobald sie beitritt.`
        : `${all} Die ${waiting}, die noch nicht beigetreten sind, sehen ihr Los, sobald sie beitreten.`;
    },
    invitedNeedsName: "Eingeladen · braucht einen Namen",
    invitedNotInDraw: "Eingeladen · nicht in der Auslosung",
    invited: "Eingeladen",
    ruleOneWay: (santa, person) => `${santa} darf ${person} nicht ziehen`,
    rulePair: (a, b) => `${a} und ${b}`,
    nameRange: "Gib einen Namen mit 1 bis 60 Zeichen ein.",
    budgetAboveZero: "Gib ein Budget über 0 ein.",
    chooseDateAndTime: "Wähle ein Datum und eine Uhrzeit.",
    drawAgainRest:
      "Eine neue Auslosung ändert jedes Los. Alle sehen die Enthüllung noch einmal und bekommen eine E-Mail. Das lässt sich nicht rückgängig machen.",
    openedOf: (opened, members) => `${opened} von ${members} Personen haben ihr Los geöffnet.`,
    nobodyOpened: "Noch niemand hat sein Los geöffnet.",
    addTitle: (who) => `${who} zur Auslosung hinzufügen?`,
    addText: (who) =>
      `${who} bekommt ein Wichtelkind. Ein Wichtel bekommt ${who} als neues Wichtelkind, sieht die Enthüllung noch einmal und bekommt eine E-Mail, falls er schon beigetreten ist.`,
    removeTitle: (who) => `${who} entfernen?`,
    removeInviteText: "Die Einladung endet. Du kannst diese Adresse später wieder einladen.",
    removeDrawnText: (who) =>
      `${who} verlässt die Wichtelrunde. Der Wichtel von ${who} bekommt ein neues Wichtelkind und eine E-Mail, falls er schon beigetreten ist.`,
    removeText:
      "Diese Person verlässt die Wichtelrunde. Du kannst die Adresse später wieder einladen.",
    invitedToday: "Heute eingeladen",
    invitedYesterday: "Gestern eingeladen",
    invitedDaysAgo: (days) => `Vor ${days} Tagen eingeladen`,
    needsName: (invited) => `Braucht einen Namen · ${invited}`,
    notInDraw: "Nicht in der Auslosung",
    matchNotOpened: "Los nicht geöffnet",
    noWishlist: "Noch keine Wunschliste",
    statAccepted: "Einladungen angenommen",
    statWishlists: "Wunschlisten begonnen",
    statOpened: "Lose geöffnet",
    statBought: "Geschenke gekauft",
    statWrapped: "Geschenke eingepackt",
    defaultCurrency: "EUR",
  },

  join: {
    invalidLabel: "Ungültiger Einladungslink",
    incomplete: "Dieser Einladungslink ist unvollständig",
    askNewLink: "Frag deine Orga nach einem neuen Einladungslink.",
    didNotWork: "Diese Einladung hat nicht funktioniert. Frag deine Orga nach einer neuen.",
    failedLabel: "Einladung hat nicht funktioniert",
    otherEmail: "Diese Einladung ist für eine andere E-Mail-Adresse",
    doesNotWork: "Diese Einladung funktioniert nicht",
    switchAccount: "Abmelden, um das Konto zu wechseln",
    joiningLabel: "Wichtelrunde beitreten",
    joining: "Du trittst der Wichtelrunde bei",
    oneMoment: "Einen Moment.",
  },

  profile: {
    hintPlaceholders: ["Kaffee, stark und schwarz", "Krimis", "Vögel am Fenster"],
    factPlaceholders: [
      "Ich habe auf einer Kanutour mal einen Elch getroffen.",
      "Ich backe jeden Sonntag Brot.",
      "Ein kurzer Fakt über dich",
    ],
    enterName: "Gib deinen Namen ein.",
    setUp: "Richte dein Profil ein",
    saveAndJoin: "Speichern und beitreten",
    notYou: "Nicht du?",
    saved: "Gespeichert",
    saveChanges: "Änderungen speichern",
    discard: "Verwerfen",
    you: "Du",
    hintsPanel: "Tipps für deinen Wichtel",
    funFacts: "Lustige Fakten",
    signInPanel: "Anmeldung",
    yourName: "Dein Name",
    threeHints: "Drei Tipps für deinen Wichtel",
    pleaseNo: "Bitte nicht",
    pleaseNoPlaceholder: "Zum Beispiel: Kerzen",
    tryAgainDot: "Versuch es nochmal.",
    notSaved: "Dein Profil wurde nicht gespeichert",
  },

  avatar: {
    change: "Avatar ändern",
    choose: "Wähle deinen Avatar",
    use: "Diesen Avatar verwenden",
    color: "Farbe",
    character: "Figur",
    noCharacter: "Keine Figur",
    colors: { amber: "Bernstein", pine: "Tanne", rose: "Rose", sky: "Himmel", violet: "Violett" },
    characters: {
      bumble: "Bumble",
      clarice: "Clarice",
      hermey: "Hermey",
      "mrs-claus": "Mrs. Claus",
      rudolph: "Rudolph",
      sam: "Sam",
      santa: "Weihnachtsmann",
      "yukon-cornelius": "Yukon Cornelius",
    },
  },

  today: {
    loadFailed: "Heute wurde nicht geladen.",
    revealOpen: "Die Auflösung ist offen",
    seeReveal: "Zur Auflösung",
    hintsOf: (name) => `Tipps von ${name}`,
    timeToParty: "Zeit bis zur Feier",
    yourHints: "Deine Tipps",
    openedRow: "Los geöffnet",
    accepted: "Angenommen",
    wishlistStarted: "Wunschliste begonnen",
    giftBought: "Geschenk gekauft",
    wrapped: "Eingepackt",
    inviteTo: (exchange) => `Einladung zu ${exchange}`,
    invitedYou: (organizer) =>
      `${organizer} hat dich eingeladen. Öffne den Link in deiner E-Mail, um beizutreten.`,
    noExchange: "Noch keine Wichtelrunde",
    askOrStart: "Frag deine Orga nach einem Einladungslink oder starte deine eigene Wichtelrunde.",
    askForLink: "Frag deine Orga nach einem Einladungslink.",
    createExchange: "Wichtelrunde erstellen",
  },

  gift: {
    idea: "Idee",
    bought: "Gekauft",
    wrapped: "Eingepackt",
    markBought: "Als gekauft markieren",
    markWrapped: "Als eingepackt markieren",
    updateFailed: "Der Geschenkstatus wurde nicht geändert. Versuch es nochmal.",
    budget: (amount) => `Budget ${amount}`,
    status: "Geschenkstatus",
    readyFor: (day) => `Du bist bereit für ${day}`,
    readyForParty: "Du bist bereit für die Feier",
    didNotChange: "Der Geschenkstatus hat sich nicht geändert",
  },

  hero: {
    yourPerson: "Dein Wichtelkind",
    personHidden: "Dein Wichtelkind ist verborgen",
    santaFor: "Du bist der Wichtel für",
    hidden: "Verborgen",
    tapToShow: "Zum Zeigen tippen",
    beforeDraw: "Vor der Auslosung",
    yourMatch: "Dein Los",
    notDrawn: "Noch nicht gelost",
    ended: "Diese Wichtelrunde ist beendet",
    notInDraw: "Du bist nicht in dieser Auslosung",
    endedText: "Diese Wichtelrunde ist vorbei.",
    notInDrawText:
      "Die Auslosung war, bevor du beigetreten bist. Bitte deine Orga, dich hinzuzufügen.",
    drawWhenAllIn: "Gelost wird, wenn alle dabei sind.",
    onePerson: "Eine Person",
    inviteThree: "Lade vor der Auslosung mindestens 3 Personen ein.",
    allIn: "Alle sind dabei. Bereit für die Auslosung.",
  },

  panels: {
    boughtOf: (bought, total) => `${bought} von ${total} gekauft`,
    addIdea: "Idee hinzufügen",
    noIdeas: "Noch keine Ideen",
    santaChooses: "Dein Wichtel sucht aus dieser Liste aus.",
    addFirst: "Füge deine erste Idee hinzu",
    groupProgress: "Fortschritt der Gruppe",
    countOf: (label, count, total) => `${label}: ${count} von ${total}`,
    edit: "Bearbeiten",
    noHints: "Noch keine Tipps.",
    pleaseNo: (text) => `Bitte nicht: ${text}`,
    loadingToday: "Heute wird geladen",
    loading: "Wird geladen",
  },

  drawHero: {
    opensIn: "Die Auslosung beginnt in",
    invitesSent: "Einladungen gesendet",
    resendInvites: "Einladungen erneut senden",
    changeTime: "Uhrzeit ändern",
    invitesFailed: "Die Einladungen wurden nicht gesendet. Versuch es nochmal.",
    didNotRun: "Die Auslosung hat nicht stattgefunden",
    didNotRunText:
      "Noch ist keine Auslosung möglich: Es sind zu wenige Personen, eine Person in der Auslosung hat keinen Namen, oder die Regeln lassen keine Auslosung zu.",
    openDraw: "Zur Auslosung",
    ready: "Dein Los ist bereit",
    openAlone: "Öffne dein Päckchen, wenn du allein bist.",
    openBox: "Päckchen öffnen",
    nobodyOpened: "Noch niemand hat sein Los geöffnet.",
    everyoneOpened: (opened, total) => (
      <>
        {opened} von {total}. Alle haben ihr Los geöffnet.
      </>
    ),
    someOpened: (count, opened, total) => (
      <>
        {opened} von {total} {count === 1 ? "hat sein" : "haben ihr"} Los geöffnet.
      </>
    ),
    notUpdating: (time) => `Keine Aktualisierung. Zuletzt gezählt um ${time}.`,
  },

  reveal: {
    label: "Enthüllung deines Loses",
    gotIt: "Verstanden",
    playAgain: "Nochmal abspielen",
    open: {
      title: "Du bist der Wichtel für",
      secretUntil: (day) => `Verrate es niemandem bis ${day}.`,
      secret: "Verrate es niemandem bis zur Feier.",
      button: "Zur Wunschliste",
      live: (name) => `Du bist der Wichtel für ${name}.`,
    },
    reduced: {
      title: "Dein Los ist da.",
      sub: "Tippe, um das Päckchen zu öffnen.",
      button: "Päckchen öffnen",
      live: "Dein Los ist bereit. Aktiviere den Knopf, um das Päckchen zu öffnen.",
    },
    ready: {
      title: "Dein Los ist da.",
      sub: "Tippe auf das Päckchen. Da ist etwas drin.",
      button: "Päckchen schütteln",
      live: "Dein Los ist bereit. Aktiviere den Knopf, um das Päckchen zu schütteln.",
    },
    stir: {
      title: "Es hat sich bewegt.",
      sub: "Weiter so.",
      button: "Nochmal schütteln",
      live: "Das Päckchen hat sich bewegt. Aktiviere den Knopf, um es nochmal zu schütteln.",
    },
    cracked: {
      title: "Die Schleife ist locker.",
      sub: "Halte das Päckchen, bis es aufgeht.",
      button: "Zum Öffnen halten",
      live: "Die Schleife ist locker. Halte den Knopf gedrückt, um das Päckchen zu öffnen.",
    },
    missTap: {
      title: "Die Schleife ist locker.",
      sub: "Tippe, um es jetzt zu öffnen.",
      button: "Päckchen öffnen",
      live: "Drück den Knopf, um das Päckchen zu öffnen.",
    },
    miss: {
      title: "Die Schleife ist locker.",
      sub: "Es ist wieder zugegangen. Halte etwas länger.",
      button: "Zum Öffnen halten",
      live: "Das Päckchen ist wieder zu. Halte den Knopf etwas länger gedrückt.",
    },
  },

  theReveal: {
    who: "Wer war dein Wichtel?",
    thread: "Verlauf",
    yourSanta: "Dein Wichtel",
    youWereSantaFor: "Du warst der Wichtel für",
    yourSantaWas: "Dein Wichtel war",
    clues: (count) => `${count} ${count === 1 ? "Hinweis" : "Hinweise"}`,
    notes: (count) => `${count} ${count === 1 ? "Nachricht" : "Nachrichten"}`,
    rightOf: (right, total) => `${right} von ${total} richtig`,
    noGuess: "Kein Tipp",
    someoneLeft: "Jemand, der gegangen ist",
    right: "Richtig",
    wrong: "Falsch",
    elfMailWith: (name) => `Elfenpost mit ${name}`,
    closedOn: (day) => `Geschlossen am ${day}`,
    closed: "Geschlossen",
    guessLeft: (label) => `${label}: jemand, der gegangen ist`,
    quiet: "Keine Hinweise und keine Nachrichten",
    keptQuiet: (name) => `${name} hat den ganzen Dezember geschwiegen.`,
    youKeptQuiet: "Du hast den ganzen Dezember geschwiegen.",
    loadFailed: "Die Auflösung wurde nicht geladen.",
    notInDraw: "Du warst nicht in der Auslosung",
    notInDrawText: "Die Auflösung zeigt jeder Person der Auslosung, wer ihr Wichtel war.",
    open: "Öffnen",
    yourCluesAndGuesses: (name) => `Deine Hinweise und die Tipps von ${name}`,
    cluesAndYourGuesses: "Hinweise und deine Tipps",
    guessed: (name) => `${name} hat getippt`,
    yourGuess: "Dein Tipp",
    loading: "Die Auflösung wird geladen",
  },

  elfMail: {
    newSr: "neu",
    buysForYou: "Beschenkt dich",
    boxNotOpened: "Päckchen nicht geöffnet",
    new: "Neu",
    clue: "Hinweis",
    clueNumber: (number) => `Hinweis ${number}`,
    guessOf: (label, name) => `${label}: ${name}`,
    kind: "Art der Nachricht",
    note: "Nachricht",
    send: "Senden",
    clues: "Hinweise",
    noGuessYet: "Noch kein Tipp",
    seeAtReveal: "Wer richtig lag, siehst du bei der Auflösung.",
    ideasOf: (name) => `Ideen von ${name}`,
    noIdeas: "Noch keine Ideen.",
  },

  guess: {
    title: "Wer ist dein Wichtel?",
    text: (clue) => `Ein Tipp für Hinweis ${clue}. Die Antwort siehst du bei der Auflösung.`,
    save: "Tipp speichern",
  },

  mailPage: {
    starters: [
      "Welche Größe trägst du?",
      "Welche Idee wünschst du dir am meisten?",
      "Gibt es eine Farbe, die du liebst?",
    ],
    loadFailed: "Die Elfenpost wurde nicht geladen.",
    opensAfterDraw: "Die Elfenpost öffnet nach der Auslosung",
    opensAfterDrawText:
      "Dann kannst du deinem Wichtelkind schreiben, und dein Wichtel kann dir schreiben.",
    startedFresh: "Die Wichtelrunde hat sich geändert, deshalb beginnt die Elfenpost von vorn.",
    openBoxFirst: "Öffne zuerst dein Päckchen",
    openBoxFirstText:
      "Die Elfenpost zeigt dein Wichtelkind, nachdem du das Päckchen geöffnet hast.",
    opensAtReveal: "Öffnet bei der Auflösung",
    guessWho: "Rate, wer",
    oneGuessEach: "Ein Tipp für jeden Hinweis",
    noNotes: "Noch keine Nachrichten",
    noNotesText: "Dein Wichtel kann dir hier schreiben. Du antwortest auf dieser Seite.",
    nameHidden: "Der Name bleibt bis zur Auflösung verborgen.",
    answerSanta: "Antworte deinem Wichtel",
    ask: (name) => `Stell ${name} eine Frage`,
    seesFrom: (name) => `${name} sieht sie von „Dein Wichtel“.`,
    seesYouAs: (name) => `${name} sieht dich als „Dein Wichtel“.`,
    madeGuess: (name) => `${name} hat getippt`,
    seeAtReveal: "Du siehst es bei der Auflösung",
    writeTo: (name) => `Schreib ${name}`,
    factAboutYou: "Ein Fakt über dich",
    closed: "Die Elfenpost wurde geschlossen, als die Wichtelrunde endete.",
    loading: "Die Elfenpost wird geladen",
    notSent: "Nicht gesendet",
  },

  wishlist: {
    topPick: "Topwunsch",
    noHints: "Noch keine Tipps.",
    askToJoin: "Frag deine Orga nach einem Einladungslink, um einer Wichtelrunde beizutreten.",
    loadFailed: "Deine Wunschliste wurde nicht geladen.",
    loading: "Deine Wunschliste wird geladen",
    orderFailed: "Die neue Reihenfolge wurde nicht gespeichert. Versuch es nochmal.",
    topPickFailed: "Der Topwunsch wurde nicht geändert. Versuch es nochmal.",
    outOfDate: "Die Liste ist vielleicht nicht aktuell",
    outOfDateText:
      "Die Wunschliste wurde nicht aktualisiert. Prüfe sie, bevor du eine Idee noch einmal hinzufügst.",
    changeFailed: "Die Änderung wurde nicht gespeichert",
    actionsFor: (title) => `Aktionen für ${title}`,
    editIdea: "Idee bearbeiten",
    moveUp: "Nach oben",
    moveDown: "Nach unten",
    clearTopPick: "Kein Topwunsch mehr",
    makeTopPick: "Zum Topwunsch machen",
  },

  idea: {
    saveFailed: "Die Idee wurde nicht gespeichert. Versuch es nochmal.",
    enterHttps: "Gib eine https-Adresse ein.",
    enterTitle: "Gib einen Titel für diese Idee ein.",
    add: "Hinzufügen",
    type: "Art der Idee",
    link: "Link",
    text: "Text",
    title: "Titel",
    titlePlaceholder: "Zum Beispiel: ein Tagesausflug ans Meer",
    linkPlaceholder: "Füge einen Link aus einem Shop ein",
    reading: "Die Shopseite wird gelesen",
    readingDots: "Die Shopseite wird gelesen…",
    unreadable: "Wir konnten den Link nicht lesen",
    timeout: "Der Shop hat nicht rechtzeitig geantwortet. Prüfe den Link oder gib einen Titel ein.",
    checkLink: "Prüfe den Link oder gib einen Titel ein.",
    typeTitle: "Titel eingeben",
    price: "Preis",
    optional: "Optional",
    noTitle: "Der Shop hat keinen Titel geschickt. Gib einen Titel ein.",
    noTitleNoPicture: "Der Shop hat weder Titel noch Bild geschickt. Gib einen Titel ein.",
    note: "Notiz",
    notePlaceholder: "Größe, Farbe, ein Detail",
    removeFailed: "Die Idee wurde nicht entfernt. Versuch es nochmal.",
    removeTitle: (title) => `„${title}“ entfernen?`,
    removeIdea: "Idee entfernen?",
    santaSees: "Dein Wichtel sieht die Änderung sofort.",
    keep: "Idee behalten",
    removing: "Wird entfernt…",
    couldNotSave: "Idee nicht gespeichert",
    couldNotRemove: "Idee nicht entfernt",
    tooMany: "Zu viele Anfragen",
    tryAgainIn: (seconds) => `Versuch es in ${seconds} s nochmal.`,
  },

  ideas: {
    count: (count) => (count === 1 ? "1 Idee" : `${count} Ideen`),
    noDraw: "Die Auslosung hat noch nicht stattgefunden.",
    whenDrawn: "Nach der Auslosung erscheinen hier die Ideen und Tipps deines Wichtelkinds.",
    backToday: "Zurück zu Heute",
    loadFailed: "Die Geschenkideen wurden nicht geladen.",
    loading: "Geschenkideen werden geladen",
    updateFailed: "Die Idee wurde nicht geändert. Versuch es nochmal.",
    ideasFor: (name) => `Ideen für ${name}`,
    noneAdded: (name) => `${name} hat keine Ideen hinzugefügt. Du hast die Tipps.`,
    openShop: (title) => `Shop für ${title} öffnen`,
    unmark: (title) => `${title} nicht mehr als gekauft markieren`,
    boughtEarlierUnmark: "Schon gekauft – zum Aufheben klicken",
    markedUnmark: "Als gekauft markiert – zum Aufheben klicken",
    boughtEarlier: "Schon gekauft",
    hintsFrom: (name) => `Tipps von ${name}`,
    didNotUpdate: "Idee nicht geändert",
  },

  organize: {
    settings: "Einstellungen",
    dashboard: "Übersicht",
    notOrganizer: "Du organisierst diese Wichtelrunde nicht.",
    notOrganizerText:
      "Nur die Orga kann Personen, Regeln, Ausschlüsse und die Auslosung verwalten.",
    allAssignments: "Alle Lose",
    steps: { people: "Personen", rules: "Regeln", exclude: "Ausschlüsse", draw: "Auslosung" },
    stepsLabel: "Schritte zum Organisieren",
    joinedOf: (joined, total) => `${joined} von ${total} beigetreten`,
    joined: (joined) => `${joined} beigetreten`,
    none: "Keine",
    rules: (count) => `${count} ${count === 1 ? "Regel" : "Regeln"}`,
    perGift: (amount) => `${amount} pro Geschenk`,
    atTheDraw: "Bei der Auslosung",
    notJoined: "Noch nicht beigetreten",
    drawTime: "Zeitpunkt der Auslosung",
    budget: "Budget",
    party: "Feier",
    needsName: "Alle in der Auslosung brauchen einen Namen",
    noDraw: "Keine Auslosung möglich",
    changeExclusions: "Ändere die Ausschlüsse oder lade mehr Personen ein.",
    blockingRules: "Blockierende Regeln",
    removeRule: "Diese Regel entfernen",
    goExclusions: "Zu den Ausschlüssen",
    goPeople: "Zu den Personen",
    inviteMore: "Mehr Personen einladen",
    mailDraw: "Die Auslosung ist gespeichert. Sag allen, dass ihr Los bereit ist.",
    mailChange:
      "Die Änderung ist gespeichert. Sag allen, dass sie die App öffnen und ihr Los ansehen sollen.",
    mailsFailed: (count) =>
      count === 1 ? "1 E-Mail wurde nicht gesendet" : `${count} E-Mails wurden nicht gesendet`,
    loading: {
      people: "Personen werden geladen",
      rules: "Regeln werden geladen",
      exclude: "Ausschlüsse werden geladen",
      draw: "Auslosung wird geladen",
    },
    failed: {
      people: "Die Personen wurden nicht geladen.",
      rules: "Die Regeln wurden nicht geladen.",
      exclude: "Die Ausschlüsse wurden nicht geladen.",
      draw: "Die Auslosung wurde nicht geladen.",
      organize: "Organisieren wurde nicht geladen.",
    },
    exchangeName: "Name der Wichtelrunde",
    namePlaceholder: "Familienwichteln 2026",
    budgetPerGift: "Budget pro Geschenk",
    currency: "Währung",
    partyDate: "Datum der Feier",
    partyTime: "Uhrzeit der Feier",
    createText:
      "Lege Namen, Budget und Datum der Feier fest. Bis zur Auslosung kannst du sie noch ändern.",
    namedOnly:
      "Auf dieser Seite können nur die genannten Orgas eine Wichtelrunde erstellen. Frag deine Orga nach einem Einladungslink.",
    notCreated: "Die Wichtelrunde wurde nicht erstellt",
    creating: "Wird erstellt…",
    create: "Wichtelrunde erstellen",
  },

  dashboard: {
    hiddenUntilHold:
      "Verborgen, bis du einen Knopf gedrückt hältst. Die Liste zeigt auch dein eigenes Los.",
    viewAll: "Alle Lose ansehen",
    endedOn: (day) => `Die Wichtelrunde endete am ${day}`,
    ended: "Die Wichtelrunde ist beendet",
    revealOpen:
      "Die Auflösung ist offen. Jede Person sieht ihren eigenen Wichtel und niemand sieht den Wichtel einer anderen Person.",
    theDraw: "Die Auslosung",
    notDrawn:
      "Noch nicht gelost. Alle, die du eingeladen hast, sind in der Auslosung, ob beigetreten oder nicht.",
    progress: "Fortschritt der Wichtelrunde",
    afterDraw: "nach der Auslosung",
    of: (total) => `von ${total}`,
    people: (count) => `${count} ${count === 1 ? "Person" : "Personen"}`,
    nudge: "Braucht einen Schubs",
    noPeople: "Noch keine Personen",
    inviteFamily: "Lade deine Familie ein, um zu starten.",
    invitePeople: "Personen einladen",
    nobody: "Niemand braucht einen Schubs",
    allDoneDrawn: "Alle haben angenommen, eine Wunschliste begonnen und ihr Los geöffnet.",
    allDone: "Alle haben angenommen und eine Wunschliste begonnen.",
    edit: (who) => `${who} bearbeiten`,
    countsOnly: "Geschenke erscheinen nur als Anzahl, damit kein Los durchsickert.",
    end: "Wichtelrunde beenden",
    endText: (day) =>
      `Die Auflösung zeigt dann jeder Person, wer ihr Wichtel war. Die Wichtelrunde endet am ${day} von selbst.`,
    endTitle: "Wichtelrunde beenden?",
    endConfirm: (people) =>
      `Die Auflösung öffnet für alle ${people} Personen. Jede Person sieht, wer ihr Wichtel war. Die Elfenpost schließt. Das lässt sich nicht rückgängig machen.`,
    keepOpen: "Offen lassen",
    notEnded: "Die Wichtelrunde wurde nicht beendet",
    loading: "Organisieren wird geladen",
  },

  people: {
    acceptedOf: (accepted, total) => `${accepted} von ${total} angenommen`,
    openedOf: (opened, total) => `${opened} von ${total} geöffnet`,
    inviteBelow: "Lade unten deine Familie ein.",
    remove: (who) => `${who} entfernen`,
    organizer: "Orga",
    addToDrawOf: (who) => `${who} zur Auslosung hinzufügen`,
    addToDraw: "Zur Auslosung hinzufügen",
    newDrawDone: "Die neue Auslosung ist fertig",
    removed: (who) => `${who} entfernt`,
    inDraw: (who) => `${who} ist in der Auslosung`,
    drawAgainTitle: "Neu auslosen?",
    keepDraw: "Diese Auslosung behalten",
    keep: "Behalten",
    notNow: "Nicht jetzt",
    drawAgainWithout: (who) => `Ohne ${who} neu auslosen`,
    drawAgain: "Neu auslosen",
    whoNotRemoved: (who) => `${who} wurde nicht entfernt`,
    whoNotAdded: (who) => `${who} wurde nicht hinzugefügt`,
    drawNotFinished: "Die Auslosung wurde nicht beendet",
    notRemoved: "Die Person wurde nicht entfernt",
    notAdded: "Die Person wurde nicht hinzugefügt",
    invitesSent: (count) => `${count} ${count === 1 ? "Einladung" : "Einladungen"} gesendet`,
    notEmails: (words) =>
      `${words.length === 1 ? "Das ist keine E-Mail-Adresse" : "Das sind keine E-Mail-Adressen"}: ${words.join(", ")}`,
    atMost: (limit) => `Sende höchstens ${limit} Einladungen auf einmal.`,
    inviteByEmail: "Per E-Mail einladen",
    invitesFailed: "Die Einladungen wurden nicht gesendet",
    emailAddresses: "E-Mail-Adressen",
    already: (addresses) => `Schon in der Wichtelrunde: ${addresses.join(", ")}`,
    sendInvites: "Einladungen senden",
    sendCount: (count) => `${count} ${count === 1 ? "Einladung" : "Einladungen"} senden`,
    inviteLink: "Einladungslink",
    allJoined: "Alle sind beigetreten.",
    personalLink:
      "Jede eingeladene Person bekommt einen persönlichen Link. Lade eine Person zuerst per E-Mail ein.",
    linkFailed: "Der Link wurde nicht erstellt",
    person: "Person",
    copied: "Kopiert",
    copyLink: "Link kopieren",
    onlyFor: (who) =>
      `Nur ${who} kann diesen Link verwenden. Ein neuer Link ersetzt den vorherigen.`,
  },

  invited: {
    nameNotSaved: "Der Name wurde nicht gespeichert",
    inviteNotSent: "Die Einladung wurde nicht gesendet",
    displayName: "Anzeigename",
    namePlaceholder: "Name für die Auslosung",
    avatar: "Avatar",
    sent: "Einladung gesendet",
    resend: "Einladung erneut senden",
  },

  rules: {
    drawDone: "Die Auslosung ist fertig",
    stay: "Die Regeln bleiben bis zur Feier, wie sie sind.",
    notSaved: "Die Regeln wurden nicht gespeichert",
    save: "Regeln speichern",
  },

  exclusions: {
    cantDraw: "Darf nicht ziehen",
    neverEachOther: "Nie gegenseitig",
    title: "Wer wen nicht ziehen darf",
    already: (rule) => `„${rule}“ steht schon auf der Liste.`,
    chooseOther: "Wähle zwei andere Personen.",
    notAdded: "Die Regel wurde nicht hinzugefügt",
    notRemoved: "Die Regel wurde nicht entfernt",
    noRules: "Keine Regeln",
    anyone: "Alle dürfen alle ziehen.",
    lastYear: "Letztes Jahr",
    bothWays: "In beide Richtungen",
    removeRule: (rule) => `Die Regel „${rule}“ entfernen`,
    addRule: "Regel hinzufügen",
    santa: "Wichtel",
    direction: "Richtung",
    add: "Regel hinzufügen",
    choose: "Wähle eine Person",
  },

  draw: {
    didNotStart: "Die Auslosung hat nicht begonnen",
    nothingSaved: "Nichts wurde gespeichert. Versuch es nochmal.",
    drawNames: "Namen auslosen",
    drawing: "Wird ausgelost…",
    drawNow: "Jetzt auslosen",
    explain:
      "Jede Person bekommt eine andere Person, die sie beschenkt. Niemand zieht sich selbst oder einen Ausschluss.",
    waitingOne: "Diese Person ist in der Auslosung und sieht ihr Los, sobald sie beitritt.",
    waitingMany: "Sie sind in der Auslosung und sehen ihr Los, sobald sie beitreten.",
    openedOf: (opened, total) => (
      <>
        {opened} von {total} haben ihr Los geöffnet.
      </>
    ),
    drewOnNight: "Die App hat in der Losnacht gelost. Sag allen, dass ihr Los bereit ist.",
    someoneOpened: "Jemand hat sein Los geöffnet",
    pressToConfirm: "Drück noch einmal auf Neu auslosen, um die neue Auslosung zu bestätigen.",
    when: "Wann",
    timeNotSaved: "Der Zeitpunkt der Auslosung wurde nicht gespeichert",
    date: "Datum",
    time: "Uhrzeit",
    countdownExplain:
      "Alle sehen unter Heute einen Countdown. Zu dieser Zeit lost die App, und jede Person öffnet ihr Päckchen für sich.",
    setTime: "Zeitpunkt der Auslosung festlegen",
    keepTime: "Uhrzeit behalten",
    notPossibleAt: (time) =>
      `Um ${time} war keine Auslosung möglich: Es waren zu wenige Personen, eine Person in der Auslosung hatte keinen Namen, oder die Regeln ließen keine Auslosung zu. Wähle eine neue Uhrzeit oder lose jetzt.`,
    drawsAtThisTime: "Die App lost zu dieser Zeit. Alle sehen den Countdown unter Heute.",
    oneNotAccepted: "1 Person hat nicht angenommen",
    manyNotAccepted: (count) => `${count} Personen haben nicht angenommen`,
    allInAt: (time) =>
      `Um ${time} sind alle in der Auslosung. Wer noch nicht beigetreten ist, sieht das Los beim Beitritt.`,
    notCancelled: "Die Losnacht wurde nicht abgesagt",
    cancelNight: "Losnacht absagen",
    ownMatchToo: "Das zeigt auch dein eigenes Los",
    keepToYourself: "Behalte den Bildschirm für dich.",
    assignmentsFailed: "Die Lose wurden nicht geladen",
    holdLabel: "Halten, um alle Lose zu zeigen",
    showing: "Alle Lose werden gezeigt",
    holdToShow: "Zum Zeigen halten",
    loadingAssignments: "Die Lose werden geladen…",
    release: "Loslassen, um die Liste zu verbergen.",
    keepPressed: "Halte den Knopf gedrückt, bis der Ring voll ist.",
    buysFor: "Beschenkt",
    buysForSr: "beschenkt",
  },

  preview: {
    draw: (number) => `Auslosung ${number}`,
    close: "Vorschau schließen",
    explain:
      "Hefte die Paare an, die dir gefallen. Neu auslosen ändert nur die anderen. Nichts wird gesendet, bis du eine Auslosung verwendest.",
    notSaved: "Die Auslosung wurde nicht gespeichert",
    noNew: "Keine neue Auslosung",
    peopleChanged: "Die Personen haben sich geändert",
    noLongerFits:
      "Diese Vorschau passt nicht mehr zu den Personen der Wichtelrunde. Lose neu aus, um alle zu sehen.",
    pairs: "Paare",
    you: "Du",
    tapToShow: "Dein Wichtel · zum Zeigen tippen",
    givesTo: "beschenkt",
    keepYours: "Deinen Wichtel behalten",
    keepOf: (who) => `Den Wichtel von ${who} behalten`,
    drawAgain: (free) => `${free} neu auslosen`,
    use: "Diese Auslosung verwenden",
  },
};
