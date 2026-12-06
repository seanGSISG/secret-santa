import { type } from "arktype";
import postgres from "postgres";

const MailRows = type({ id: "string", text: "string" }).array();

/**
 * The inbox of the journey: the `outbox` table of the database of the app, where the app keeps
 * each mail instead of delivering it (`MAIL_TRANSPORT=outbox`). `link` waits for a new mail and
 * returns the first link in it. Each mail is returned once, so a second sign-in link to the same
 * address is a new mail. Call `close` when the journey ends.
 *
 * @example
 * const inbox = openInbox(settings.databaseUrl);
 * await page.goto(await inbox.link("ann@example.com", "Sign in to Secret Santa"));
 */
export function openInbox(databaseUrl: string) {
  const sql = postgres(databaseUrl, { max: 1 });
  const read = new Set<string>();

  return {
    async link(to: string, subject: string): Promise<string> {
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline) {
        const rows = MailRows([
          ...(await sql`select id, text from outbox where "to" = ${to} and subject = ${subject} order by sent_at`),
        ]);
        if (rows instanceof type.errors) throw new Error(rows.summary);
        const mail = rows.find((row) => !read.has(row.id));
        if (mail) {
          read.add(mail.id);
          const link = mail.text.match(/https?:\/\/\S+/)?.[0];
          if (!link) throw new Error(`The mail "${subject}" to ${to} has no link.`);
          return link;
        }
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
      throw new Error(`No mail "${subject}" arrived for ${to} within 30 seconds.`);
    },

    close: () => sql.end({ timeout: 5 }),
  };
}

export type Inbox = ReturnType<typeof openInbox>;
