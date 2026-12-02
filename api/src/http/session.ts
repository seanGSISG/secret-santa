import type { Auth } from "../auth/auth";

/** The person who is signed in, with the fields the routes need. */
export type CurrentUser = { id: string; email: string };

/**
 * Reads the session from the request headers and gives the person, or null when nobody is
 * signed in. The routes use it instead of calling the library themselves.
 *
 * @example
 * const user = await currentUser(auth, c.req.raw.headers);
 * if (!user) return c.json({ message: "Ask for a sign-in link first." }, 401);
 */
export async function currentUser(auth: Auth, headers: Headers): Promise<CurrentUser | null> {
  const session = await auth.api.getSession({ headers });
  return session ? { id: session.user.id, email: session.user.email } : null;
}
