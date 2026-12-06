# Secret Santa

A gift exchange for your family, where the draw stays secret and opening it is half the fun.

![The lid flies off the gift box: You're the Secret Santa for Theo.](../images/today-opening-desktop.png)

<table>
  <tr>
    <td width="33%"><img src="../images/today-box-phone.png" alt="A closed gift box on a phone"></td>
    <td width="33%"><img src="../images/today-revealed-phone.png" alt="The name is out"></td>
    <td width="33%"><img src="../images/today-dashboard-phone.png" alt="Today on a phone"></td>
  </tr>
  <tr>
    <td valign="top"><b>Shake it, then hold it.</b> Each person opens their own box, on their own phone.</td>
    <td valign="top"><b>One name, for your eyes only.</b> The other people cannot see it. The organizer sees counts, not names.</td>
    <td valign="top"><b>Today.</b> Your person, their hints, your own list, and the days to the party.</td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="../images/wishlist-desktop.png" alt="My wishlist"></td>
    <td width="50%"><img src="../images/ideas-desktop.png" alt="Gift ideas for your person"></td>
  </tr>
  <tr>
    <td valign="top"><b>A wishlist from shop links.</b> Paste a link from any shop. The app reads the name, the picture and the price. Rank your ideas and add a note.</td>
    <td valign="top"><b>Ideas for your person.</b> Their list and their hints, with the budget next to them. Mark what you bought.</td>
  </tr>
  <tr>
    <td><img src="../images/organize-people-desktop.png" alt="Organize: people"></td>
    <td><img src="../images/organize-draw-desktop.png" alt="Organize: the draw"></td>
  </tr>
  <tr>
    <td valign="top"><b>Invite the family by email.</b> People sign in with a link. No passwords.</td>
    <td valign="top"><b>Set the rules, then draw.</b> A budget, a date, and the pairs who must not draw each other.</td>
  </tr>
</table>

## What it does

- Keeps the secret. No participant can see who another person drew, no mail names the person
  you buy for, and a test checks the rule on every part of the server. The organizer can look at
  the pairs only on one screen, behind a deliberate press and hold.
- Makes the draw a moment: a box to shake and to hold open.
- Collects wishlists, hints and "please no" notes, so that nobody has to guess.
- Shows the group how far it is: who opened their box, how many gifts are bought.
- Runs at home with Docker, or on the free plans of Vercel and Neon. Your family's data stays
  in your own install.

Still to come: Elf Mail, Draw Night, The Reveal, a dashboard for the organizer, and an app that
you can install on a phone.

## Install it

Copy this into an AI agent that can run commands on your computer (Claude Code, Codex, Gemini
CLI, or another one). It asks you a few questions and does the rest.

```text
Install Secret Santa for my family.

1. Clone https://github.com/seanGSISG/secret-santa and read INSTALL.md in it.
2. Follow INSTALL.md step by step. It is written for you.
3. Ask me its questions one at a time. I am not a developer.
4. Tell me when I must do something myself, such as running the setup wizard in my own terminal.
5. Never ask me to type a password into this chat.
```

By hand: [INSTALL.md](../../INSTALL.md). For developers and coding agents:
[AGENTS.md](../../AGENTS.md).

## License

[MIT](../../LICENSE)
