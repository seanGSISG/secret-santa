import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { afterAll, describe, expect, it } from "vitest";
import { GraphMailTransport, type GraphSettings } from "./graph";
import type { Mail } from "./transport";

/** The settings of a fake tenant. No value is a real credential. */
const settings: GraphSettings = {
  tenantId: "fake-tenant",
  clientId: "fake-client",
  clientSecret: "fake-client-secret-of-the-tests",
  from: "santa@fake.example",
};

const mail: Mail = {
  to: "person@family.example",
  subject: "Sign in to Secret Santa",
  text: "Open the link.",
  html: "<p>Open the link.</p>",
};

/** One request that the fake received, with its method, path, and body. */
type FakeRequest = { method: string; path: string; body: string };

describe("the Graph mail transport", () => {
  const servers: Server[] = [];

  afterAll(async () => {
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  /** Starts a fake of the two Microsoft addresses on the loopback interface. */
  const startFake = (handler: (request: IncomingMessage, response: ServerResponse) => void) =>
    new Promise<string>((resolve, reject) => {
      const server = createServer(handler);
      server.on("error", reject);
      server.listen(0, "127.0.0.1", () => {
        servers.push(server);
        const address = server.address();
        if (address === null || typeof address === "string") {
          reject(new Error("The fake server has no port."));
          return;
        }
        resolve(`http://127.0.0.1:${address.port}`);
      });
    });

  /** Reads the whole body of one request. */
  const readBody = (request: IncomingMessage): Promise<string> =>
    new Promise((resolve) => {
      const chunks: Uint8Array[] = [];
      request.on("data", (chunk: Uint8Array) => chunks.push(chunk));
      request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    });

  /** Records every request, answers the token path, and lets the caller answer the rest. */
  const recordAndAnswer =
    (requests: FakeRequest[], answerSend: (response: ServerResponse) => void) =>
    async (request: IncomingMessage, response: ServerResponse) => {
      const body = await readBody(request);
      requests.push({ method: request.method ?? "", path: request.url ?? "", body });
      if (request.url?.endsWith("/oauth2/v2.0/token")) {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ access_token: "fake-access-token", expires_in: 3600 }));
        return;
      }
      answerSend(response);
    };

  it("makes one token call and one mail call, and the mail carries the subject and the HTML", async () => {
    const requests: FakeRequest[] = [];
    const base = await startFake(recordAndAnswer(requests, (response) => response.end("")));
    const transport = new GraphMailTransport(settings, {
      loginBaseUrl: base,
      graphBaseUrl: base,
    });

    await transport.send(mail);

    expect(requests.filter((request) => request.path.endsWith("/oauth2/v2.0/token"))).toHaveLength(
      1,
    );
    const sends = requests.filter((request) => request.path.endsWith("/sendMail"));
    expect(sends).toHaveLength(1);

    const sent: unknown = JSON.parse(sends[0]?.body ?? "null");
    expect(sent).toMatchObject({
      message: {
        subject: "Sign in to Secret Santa",
        body: { contentType: "HTML", content: mail.html },
        toRecipients: [{ emailAddress: { address: "person@family.example" } }],
      },
    });
  });

  it("throws an error that names the status and holds no secret when the send fails", async () => {
    const base = await startFake(
      recordAndAnswer([], (response) => {
        response.writeHead(500);
        response.end();
      }),
    );
    const transport = new GraphMailTransport(settings, {
      loginBaseUrl: base,
      graphBaseUrl: base,
    });

    const error: unknown = await transport.send(mail).then(
      () => null,
      (caught: unknown) => caught,
    );

    if (!(error instanceof Error)) throw new Error("The transport threw no Error.");
    expect(error.message).toContain("500");
    expect(error.message.includes(settings.clientSecret)).toBe(false);
  });

  it("stops waiting when Microsoft never answers", async () => {
    const base = await startFake(() => {});
    const transport = new GraphMailTransport(settings, {
      loginBaseUrl: base,
      graphBaseUrl: base,
      timeoutMs: 50,
    });

    const startedAt = Date.now();
    await expect(transport.send(mail)).rejects.toThrow();
    expect(Date.now() - startedAt).toBeLessThan(1000);
  });
});
