import { SMTPServer } from "smtp-server";
import { afterAll, describe, expect, it } from "vitest";
import { SmtpMailTransport, type SmtpSettings } from "./smtp";
import type { Mail } from "./transport";

const mail: Mail = {
  to: "person@family.example",
  subject: "Sign in to Secret Santa",
  text: "Open the link.",
  html: "<p>Open the link.</p>",
};

/** One mail that the fake server took, with the user that signed in (or null). */
type Received = { from: string; to: string[]; user: string | null; data: string };

describe("the SMTP mail transport", () => {
  const servers: SMTPServer[] = [];

  afterAll(async () => {
    for (const server of servers) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  /**
   * Starts a fake SMTP server on the loopback interface. It offers no STARTTLS (a random port
   * gets STARTTLS only when the server offers it) and takes the one user `santa` / `app-password`.
   */
  const startFake = (options: { authOptional: boolean }) =>
    new Promise<{ port: number; received: Received[] }>((resolve, reject) => {
      const received: Received[] = [];
      const server = new SMTPServer({
        disabledCommands: ["STARTTLS"],
        allowInsecureAuth: true,
        authOptional: options.authOptional,
        logger: false,
        onAuth(auth, _session, callback) {
          if (auth.username === "santa" && auth.password === "app-password") {
            callback(null, { user: auth.username });
          } else {
            callback(Object.assign(new Error("Invalid login"), { responseCode: 535 }));
          }
        },
        onData(stream, session, callback) {
          const chunks: Buffer[] = [];
          stream.on("data", (chunk: Buffer) => chunks.push(chunk));
          stream.on("end", () => {
            received.push({
              from: session.envelope.mailFrom === false ? "" : session.envelope.mailFrom.address,
              to: session.envelope.rcptTo.map((rcpt) => rcpt.address),
              user: typeof session.user === "string" ? session.user : null,
              data: Buffer.concat(chunks).toString("utf8"),
            });
            callback();
          });
        },
      });
      server.on("error", reject);
      server.listen(0, "127.0.0.1", () => {
        servers.push(server);
        const address = server.server.address();
        if (address === null || typeof address === "string") {
          reject(new Error("The fake server has no port."));
          return;
        }
        resolve({ port: address.port, received });
      });
    });

  const settingsFor = (port: number, overrides: Partial<SmtpSettings> = {}): SmtpSettings => ({
    host: "127.0.0.1",
    port,
    user: "santa",
    pass: "app-password",
    from: "santa@fake.example",
    ...overrides,
  });

  it("signs in and sends the text and the HTML part to the one recipient", async () => {
    const fake = await startFake({ authOptional: false });
    await new SmtpMailTransport(settingsFor(fake.port)).send(mail);

    expect(fake.received).toHaveLength(1);
    const [message] = fake.received;
    expect(message?.user).toBe("santa");
    expect(message?.from).toBe("santa@fake.example");
    expect(message?.to).toEqual(["person@family.example"]);
    expect(message?.data).toContain("Subject: Sign in to Secret Santa");
    expect(message?.data).toContain("To: person@family.example\r\n");
    expect(message?.data).toContain("Open the link.");
    expect(message?.data).toContain("<p>Open the link.</p>");
  });

  it("sends without a sign-in when no user is set", async () => {
    const fake = await startFake({ authOptional: true });
    await new SmtpMailTransport(settingsFor(fake.port, { user: "", pass: "" })).send(mail);

    expect(fake.received).toHaveLength(1);
    expect(fake.received[0]?.user).toBeNull();
  });

  it("fails with the code of the server and never the password", async () => {
    const fake = await startFake({ authOptional: false });
    const transport = new SmtpMailTransport(settingsFor(fake.port, { pass: "wrong-password" }));

    const error = await transport.send(mail).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toBe("Error: The SMTP server did not accept the mail (EAUTH, 535).");
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain(
      "wrong-password",
    );
    expect(fake.received).toHaveLength(0);
  });

  it("fails when the server cannot be reached", async () => {
    // The fake stops before the send, so the connection is refused.
    const fake = await startFake({ authOptional: true });
    await new Promise<void>((resolve) => servers.pop()?.close(() => resolve()));
    const transport = new SmtpMailTransport(settingsFor(fake.port), { timeoutMs: 200 });

    await expect(transport.send(mail)).rejects.toThrow(/^The SMTP server did not accept the mail/);
  });
});
