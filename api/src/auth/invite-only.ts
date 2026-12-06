import { and, eq, gt, isNotNull, or } from "drizzle-orm";
import type { Db } from "../db/client";
import { memberships } from "../db/schema";

/*
 * The rules of the invite-only mode. `organizerEmails` is `Env.organizerEmails`, the lower-case
 * addresses of `ORGANIZER_EMAILS`. An empty list is the open mode: anyone may sign in and create
 * an exchange.
 */

/**
 * True when the person with this address may create an exchange: anyone in the open mode, else
 * only an address of the list.
 *
 * @example
 * if (!mayCreateExchange(settings.organizerEmails, user.email)) return c.json({ message }, 403);
 */
export function mayCreateExchange(organizerEmails: readonly string[], email: string): boolean {
  return organizerEmails.length === 0 || organizerEmails.includes(email.toLowerCase());
}

/**
 * True when this address may get a sign-in link and an account: anyone in the open mode, else an
 * address of the list, a member of an exchange, or an address with an invite that has not expired.
 * In the invite-only mode the lookup runs for every address, also for one of the list, so that
 * the time of the answer does not depend on which kind of address asks.
 *
 * @example
 * if (await mayHaveAccount(db, settings.organizerEmails, email)) await sendTheLink();
 */
export async function mayHaveAccount(
  db: Db,
  organizerEmails: readonly string[],
  email: string,
): Promise<boolean> {
  if (organizerEmails.length === 0) return true;
  const [membership] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(
      and(
        eq(memberships.email, email.toLowerCase()),
        or(isNotNull(memberships.acceptedAt), gt(memberships.inviteExpiresAt, new Date())),
      ),
    )
    .limit(1);
  return membership !== undefined || mayCreateExchange(organizerEmails, email);
}
