# Secret Santa

The family draws names. Each person opens their own box. Nobody sees what is in another one.

<p align="center">
  <img src="../images/today-box-phone.png" width="30%" alt="A closed gift box: Your match is here.">
  <img src="../images/today-opening-phone.png" width="30%" alt="The lid flies off the box.">
  <img src="../images/today-revealed-phone.png" width="30%" alt="You're the Secret Santa for Theo.">
</p>

## It starts with a box

One evening in December a mail arrives: your match is here. You open the app and there is a
gift box with a question mark on it. You shake it. You shake it again. Then you hold it, and the
lid flies off.

Now you know one name. So does everybody else, and each of you knows a different one.

## Then you need an idea

Everybody keeps a wishlist. Paste a link from any shop, and the app reads the name, the picture
and the price. Or type an idea in your own words. Put the best one on top.

Your Secret Santa sees your list and your hints: what you love, and what you never want again.
When they buy something, they mark it, so the list stays honest.

![The gift ideas of the person you buy for](../images/ideas-desktop-cropped.png)

## One person runs it, and still gets a surprise

The organizer invites the family by email, sets the budget and the date of the party, and marks
the pairs who must not draw each other. Then one press runs the draw.

After that the organizer sees who opened their box and how many gifts are bought, not who drew
whom. They get a box like everybody else. One screen can show every pair, for the day something
goes wrong. It stays blank until the organizer holds a button down.

![Organize: the people of the exchange](../images/organize-people-desktop-cropped.png)

## The secret is the point

- No participant can read who another person drew. A test checks this rule on every part of the
  server.
- No mail ever names the person you buy for.
- People sign in with a link by email. There are no passwords to forget or to leak.
- Your family's data lives in your own install, at home or in your own free accounts.

## Install it

You do not need to be technical. Copy this into an AI agent that can run commands on your
computer (Claude Code, Codex, Gemini CLI, or another one):

```text
Install Secret Santa for my family.

1. Clone https://github.com/seanGSISG/secret-santa and read INSTALL.md in it.
2. Follow INSTALL.md step by step. It is written for you.
3. Ask me its questions one at a time. I am not a developer.
4. Tell me when I must do something myself, such as running the setup wizard in my own terminal.
5. Never ask me to type a password into this chat.
```

The agent asks where it should run: on a computer at home with Docker, or on the free plans of
Vercel and Neon. Both cost nothing.

By hand: follow [INSTALL.md](../../INSTALL.md) yourself. To work on the code: read
[AGENTS.md](../../AGENTS.md).

Still to come: Elf Mail, Draw Night, The Reveal, a dashboard for the organizer, and an app that
you can install on a phone.

## License

[MIT](../../LICENSE)
