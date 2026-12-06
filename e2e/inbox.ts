import { neon } from "@neondatabase/serverless";
import { type } from "arktype";

const MailRows = type({ id: "string", text: "string" }).array();

/**
 * The inbox of the journey: the `outbox` table of the preview database, where a preview keeps
 * each mail instead of delivering it (`MAIL_TRANSPORT=outbox`). `link` waits for a new mail and
 * returns the first link in it. Each mail is returned once, so a second sign-in link to the same
 * address is a new mail.
 *
 * @example
 * const inbox = openInbox(settings.databaseUrl);
 * await page.goto(await inbox.link("ann@example.com", "Sign in to Secret Santa"));
 */
export function openInbox(databaseUrl: string) {
  const sql = neon(databaseUrl);
  const read = new Set<string>();

  return {
    async link(to: string, subject: string): Promise<string> {
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline) {
        const rows = MailRows(
          await sql`select id, text from outbox where "to" = ${to} and subject = ${subject} order by sent_at`,
        );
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
  };
}

export type Inbox = ReturnType<typeof openInbox>;
