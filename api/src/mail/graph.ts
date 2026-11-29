import { type } from "arktype";
import type { Mail, MailTransport } from "./transport";

/** The settings of the Microsoft 365 tenant that sends the mail. No value is ever logged. */
export type GraphSettings = {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  from: string;
};

// The answer of the token address of Microsoft. Checked at the boundary.
const TokenAnswer = type({ access_token: "string", expires_in: "number.integer > 0" });

/**
 * Sends mail through the Microsoft Graph `sendMail` API with client credentials: one token
 * from `login.microsoftonline.com`, then one call to `graph.microsoft.com`. The token is
 * cached in memory and renewed when it is a minute from ending. It starts no timer, so the
 * API can sleep between requests.
 *
 * Microsoft Graph takes one body per message, so this transport sends the HTML part; a mail
 * program derives the plain text from it. The text part stays in the `Mail` for the other
 * transports and for the tests.
 */
export class GraphMailTransport implements MailTransport {
  #token: { value: string; expiresAt: number } | null = null;
  private readonly settings: GraphSettings;

  constructor(settings: GraphSettings) {
    this.settings = settings;
  }

  async send(mail: Mail): Promise<void> {
    const token = await this.#accessToken();
    const response = await fetch(
      `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(this.settings.from)}/sendMail`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          message: {
            subject: mail.subject,
            body: { contentType: "HTML", content: mail.html },
            toRecipients: [{ emailAddress: { address: mail.to } }],
          },
          saveToSentItems: false,
        }),
      },
    );
    if (!response.ok) {
      throw new Error(`Microsoft Graph did not accept the mail (status ${response.status}).`);
    }
  }

  /** A valid access token, from the cache or from a new client-credentials request. */
  async #accessToken(): Promise<string> {
    if (this.#token && this.#token.expiresAt > Date.now() + 60_000) {
      return this.#token.value;
    }
    const response = await fetch(
      `https://login.microsoftonline.com/${encodeURIComponent(this.settings.tenantId)}/oauth2/v2.0/token`,
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: this.settings.clientId,
          client_secret: this.settings.clientSecret,
          scope: "https://graph.microsoft.com/.default",
        }),
      },
    );
    if (!response.ok) {
      throw new Error(`Microsoft login did not give an access token (status ${response.status}).`);
    }
    const answer: unknown = await response.json();
    const parsed = TokenAnswer(answer);
    if (parsed instanceof type.errors) {
      throw new Error("Microsoft login gave an answer that the API does not understand.");
    }
    this.#token = { value: parsed.access_token, expiresAt: Date.now() + parsed.expires_in * 1000 };
    return this.#token.value;
  }
}
