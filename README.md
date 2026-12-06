# Secret Santa

A gift exchange for your family, where the draw stays secret and opening it is half the fun.

<p align="center">
  <img src="docs/images/reveal-phone.gif" width="320" alt="A gift box on a phone. The person shakes it, holds it, the lid flies off, and a name appears: You're the Secret Santa for Theo.">
</p>

**Shake it, then hold it.** Each person opens their own box, on their own phone. The other people
cannot see the name. The organizer sees counts, not names.

<p align="center">
  <img src="docs/images/today-dashboard-phone.png" width="240" alt="Today: your person, their hints, and your own wishlist">
  <img src="docs/images/wishlist-phone.png" width="240" alt="My wishlist, with prices and notes">
  <img src="docs/images/ideas-phone.png" width="240" alt="The gift ideas of your person, with prices and notes">
</p>

**A wishlist from shop links.** Paste a link from any shop. The app reads the name, the picture
and the price. Your Santa sees your list and your hints, and marks what they bought.

![Organize: the people of the exchange, and the numbers at the draw](docs/images/organize-people-desktop-cropped.png)

**Invite, set the rules, draw.** Invites by email, a budget, a date, and the pairs who must not
draw each other. People sign in with a link. No passwords.

<p align="center">
  <img src="docs/images/organize-assignments-desktop.gif" width="560" alt="All assignments: the list of pairs is empty until the organizer holds a button down, and it empties again at the release.">
</p>

**Even the organizer has to mean it.** The one screen that shows every pair stays empty until
the organizer holds a button down.

## What it does

- Keeps the secret. No participant can see who another person drew, no mail names the person
  you buy for, and a test checks the rule on every part of the server. The organizer can look at
  the pairs only on one screen, behind a deliberate press and hold.
- Makes the draw a moment: a box to shake and to hold open.
- Collects wishlists, hints and "please no" notes, so that nobody has to guess.
- Shows the group how far it is: who opened their box, how many gifts are bought.
- Gives the organizer one screen for the state of the exchange: who accepted, who started a
  wishlist, who opened their box, and how many gifts are bought and wrapped.
- Runs at home with Docker, or on the free plans of Vercel and Neon. Your family's data stays
  in your own install.

Still to come: Elf Mail, Draw Night, The Reveal, and an app that you can install on a phone.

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
