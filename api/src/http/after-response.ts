import { waitUntil } from "@vercel/functions";

/** The work that `afterResponse` started and that has not ended yet. */
const pending = new Set<Promise<void>>();

/**
 * Runs `work` after the answer goes out, so that the time of the work never shows in the time
 * of the answer (a mail that only some requests send would tell the sender something). On
 * Vercel, `waitUntil` keeps the function alive until the work ends; on Bun and Docker it is a
 * no-op, and the server waits for the work when it stops (`afterResponseSettled`). A failure
 * is logged as `label` with what `failureOf` says, so `label` must name nobody.
 *
 * @example
 * afterResponse("the mail of a new note", () => mail.send({ to, ...renderNoteMail(note) }));
 * return c.json({ note }, 201);
 */
export function afterResponse(label: string, work: () => Promise<void>): void {
  const run: Promise<void> = Promise.resolve()
    .then(work)
    .catch((error: unknown) => {
      console.error(`${label} failed (${failureOf(error)})`);
    })
    .finally(() => {
      pending.delete(run);
    });
  pending.add(run);
  waitUntil(run);
}

/** Waits until every work that `afterResponse` started has ended: for tests, and on stop. */
export async function afterResponseSettled(): Promise<void> {
  while (pending.size > 0) await Promise.all([...pending]);
}

/**
 * What went wrong, for a log line: the name, the code (`EAUTH`, `ETIMEDOUT`), and the HTTP or
 * SMTP status of the error and of its causes. Never a message, which may hold an address.
 *
 * @example
 * failureOf(Object.assign(new Error("…"), { code: "EAUTH", responseCode: 535 })); // "Error, EAUTH, status 535"
 */
export function failureOf(error: unknown): string {
  const parts: string[] = [];
  let item: unknown = error;
  for (let depth = 0; depth < 3 && typeof item === "object" && item !== null; depth += 1) {
    if (depth === 0 && "name" in item && typeof item.name === "string") parts.push(item.name);
    if ("code" in item && (typeof item.code === "string" || typeof item.code === "number")) {
      parts.push(String(item.code));
    }
    if ("status" in item && typeof item.status === "number") parts.push(`status ${item.status}`);
    if ("responseCode" in item && typeof item.responseCode === "number") {
      parts.push(`status ${item.responseCode}`);
    }
    item = "cause" in item ? item.cause : undefined;
  }
  return parts.length > 0 ? parts.join(", ") : "unknown";
}
