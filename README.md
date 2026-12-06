# Secret Santa

A gift exchange for your family, where the draw stays secret and opening it is half the fun.

<p align="center">
  <img src="docs/images/reveal-phone.gif" width="320" alt="A gift box on a phone. The person shakes it, holds it, the lid flies off, and a name appears: You're the Secret Santa for Theo.">
</p>

**Shake it, then hold it.** Each person opens their own box, on their own phone. The other people
cannot see the name. The organizer sees counts, not names.

<p align="center">
  <img src="docs/images/today-phone.png" width="240" alt="Today: your person, their hints, and your own wishlist">
  <img src="docs/images/wishlist-phone.png" width="240" alt="My wishlist, with prices and notes">
  <img src="docs/images/ideas-phone.png" width="240" alt="The gift ideas of your person, with prices and notes">
</p>

**A wishlist from shop links.** Paste a link from any shop. The app reads the name, the picture
and the price. Your Santa sees your list and your hints, and marks what they bought.

<p align="center">
  <img src="docs/images/draw-night-countdown-phone.png" width="240" alt="Today before the draw: the countdown to the draw, and one person who has not accepted yet">
  <img src="docs/images/draw-night-tally-phone.png" width="240" alt="Today after the draw: your match is ready, and 4 of 6 have opened their match">
</p>

**Draw Night.** Set a time, and the app draws at that time. Everyone sees the same countdown.
Then a row of boxes shows how many people opened their match, never who.

<p align="center">
  <img src="docs/images/elf-mail-phone.png" width="240" alt="Elf Mail: notes and two numbered clues from a Secret Santa without a name, and one guess">
  <img src="docs/images/the-reveal-phone.png" width="240" alt="The Reveal: your Secret Santa was Jonas, and one of your two guesses was right">
</p>

**Elf Mail.** A Santa writes to their person without a name, and the person answers. A Santa can
also send clues. The person gets one guess for each clue.

**The Reveal.** After the party, each person opens one more box: who their Santa was, and which
of their guesses were right.

![Organize: the people of the exchange, and the numbers at the draw](docs/images/organize-people-desktop.png)

**Invite, set the rules, draw.** Invites by email, a budget, a date, the pairs who must not
draw each other, and the Santas who must not draw their person of last year again. People sign
in with a link. No passwords.

<p align="center">
  <img src="docs/images/invite-mail-phone.png" width="300" alt="The invite mail: a gift box in the snow, the name of the exchange, the budget, the party, and one button">
</p>

**Mails that look the part.** The invite, the sign-in link, "Your match is ready", and "Your
Secret Santa sent you a note". No mail names the person you buy for.

![The organizer dashboard: five counts, the people who need a nudge, and the end of the exchange](docs/images/organize-dashboard-desktop.png)

**One screen for the organizer.** Five counts, and the people who still need a nudge. Gifts show
as counts only, never next to a name.

<p align="center">
  <img src="docs/images/organize-assignments-desktop.gif" width="560" alt="All assignments: the list of pairs is empty until the organizer holds a button down, and it empties again at the release.">
</p>

**Even the organizer has to mean it.** The one screen that shows every pair stays empty until
the organizer holds a button down.

## What it does

- Keeps the secret. No participant can see who another person drew, no mail names the person
  you buy for, and a test checks the rule on every part of the server. The organizer can look at
  the pairs only in the preview of the draw, before anything is saved, and afterwards on one
  screen, behind a deliberate press and hold.
- Makes the draw a moment: a box to shake and to hold open, at once or on Draw Night.
- Lets the organizer look at a draw before it counts: pin the pairs to keep, draw the others
  again, and use the draw when it fits. Nothing is saved or sent before that.
- Draws for everyone you invite, joined or not: the organizer gives a person who has not joined
  yet a name and an avatar, and the person sees their match when they join.
- Gives each person an avatar: a color, and a character when your install has avatar images.
- Collects wishlists, hints and "please no" notes, so that nobody has to guess.
- Carries notes and clues between a Santa and their person. The Santa has no name until The
  Reveal.
- Shows the group how far it is: how many opened their box, how many gifts are bought.
- Gives the organizer one screen for the state of the exchange: who accepted, who started a
  wishlist, who opened their box, and how many gifts are bought and wrapped.
- Ends with The Reveal, on the day after the party or when the organizer ends the exchange.
- Goes on the home screen of a phone. With an `https` address it opens like an app.
- Can be invite-only on a public address: only the organizers that you name can start an
  exchange, and only they and the people they invite get a sign-in link.
- Runs at home with Docker, or on the free plans of Vercel and Neon. Your family's data stays
  in your own install.

## Install it

Copy this into an AI agent that can run commands on your computer (Claude Code, Codex, Gemini
CLI, or another one). It asks you a few questions and does the rest.

```text
Install Secret Santa for my
family. Clone this repository:
https://github.com/seanGSISG/secret-santa
Read INSTALL.md in it. Follow
it step by step: it is written
for you.
Run the setup wizard yourself.
Ask me only what it needs, one
question at a time. I am not a
developer.
Never ask me to type a
password or a secret into this
chat. The wizard opens a
private file on my computer
for them.
```

By hand: [INSTALL.md](INSTALL.md).

For developers and coding agents: [AGENTS.md](AGENTS.md). `just journey` runs the browser
journey against the app on your computer; see [docs/runbook.md](docs/runbook.md).

## License

[MIT](LICENSE)
