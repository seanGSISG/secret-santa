import { waitUntil } from "@vercel/functions";

/** The work that `afterResponse` started and that has not ended yet. */
const pending = new Set<Promise<void>>();

/**
 * Runs `work` after the answer goes out, so that the time of the work never shows in the time
 * of the answer (a mail that only some requests send would tell the sender something). On
 * Vercel, `waitUntil` keeps the function alive until the work ends; on Bun and Docker it is a
 * no-op and the process simply goes on. A failure is logged as `label`, which must name nobody.
 *
 * @example
 * afterResponse("the mail of a new note", () => mail.send({ to, ...renderNoteMail(note) }));
 * return c.json({ note }, 201);
 */
export function afterResponse(label: string, work: () => Promise<void>): void {
  const run: Promise<void> = Promise.resolve()
    .then(work)
    .catch(() => {
      console.error(`${label} failed`);
    })
    .finally(() => {
      pending.delete(run);
    });
  pending.add(run);
  waitUntil(run);
}

/** Waits until every work that `afterResponse` started has ended. For tests. */
export async function afterResponseSettled(): Promise<void> {
  while (pending.size > 0) await Promise.all([...pending]);
}
