import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { SMTPServer } from "smtp-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SmtpMailTransport, type SmtpSettings } from "./smtp";
import type { Mail } from "./transport";

const mail: Mail = {
  to: "person@family.example",
  subject: "Sign in to Secret Santa",
  text: "Open the link.",
  html: "<p>Open the link.</p>",
};

/** One mail that the fake server took, with the user that signed in (or null) and its TLS state. */
type Received = {
  from: string;
  to: string[];
  user: string | null;
  secure: boolean;
  data: string;
};

describe("the SMTP mail transport", () => {
  const servers: SMTPServer[] = [];
  const defaultCAs = getCACertificates("default");
  let tls = { key: "", cert: "" };

  // A certificate for 127.0.0.1 that this process trusts for the length of the suite, so that
  // the fake offers real STARTTLS and the transport checks it as it checks a real server.
  beforeAll(() => {
    const folder = mkdtempSync(join(tmpdir(), "smtp-test-"));
    const [key, cert] = [join(folder, "key.pem"), join(folder, "cert.pem")];
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        "-nodes",
        "-subj",
        "/CN=127.0.0.1",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
        "-days",
        "1",
        "-keyout",
        key,
        "-out",
        cert,
      ],
      { stdio: "ignore" },
    );
    tls = { key: readFileSync(key, "utf8"), cert: readFileSync(cert, "utf8") };
    rmSync(folder, { recursive: true });
    setDefaultCACertificates([...defaultCAs, tls.cert]);
  });

  afterAll(async () => {
    setDefaultCACertificates(defaultCAs);
    for (const server of servers) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  /**
   * Starts a fake SMTP server on the loopback interface that takes the one user `santa` /
   * `app-password`. It offers STARTTLS with the trusted certificate, or no STARTTLS at all.
   */
  const startFake = (options: { authOptional: boolean; starttls?: boolean }) =>
    new Promise<{ port: number; received: Received[]; auths: number }>((resolve, reject) => {
      const received: Received[] = [];
      const fake = { port: 0, received, auths: 0 };
      const server = new SMTPServer({
        ...(options.starttls === false
          ? { disabledCommands: ["STARTTLS"], allowInsecureAuth: true }
          : { key: tls.key, cert: tls.cert }),
        authOptional: options.authOptional,
        logger: false,
        onAuth(auth, _session, callback) {
          fake.auths += 1;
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
              secure: session.secure,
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
        fake.port = address.port;
        resolve(fake);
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

  it("upgrades with STARTTLS, signs in, and sends the text and the HTML part to the one recipient", async () => {
    const fake = await startFake({ authOptional: false });
    await new SmtpMailTransport(settingsFor(fake.port)).send(mail);

    expect(fake.received).toHaveLength(1);
    const [message] = fake.received;
    expect(message?.secure).toBe(true);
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

  it("refuses to sign in or send when the server offers no STARTTLS", async () => {
    const fake = await startFake({ authOptional: true, starttls: false });
    const transport = new SmtpMailTransport(settingsFor(fake.port));

    await expect(transport.send(mail)).rejects.toThrow(/^The SMTP server did not accept the mail/);
    expect(fake.auths).toBe(0);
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
