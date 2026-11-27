import { type } from "arktype";

/** The answer of `GET /api/me`. Nobody is signed in until the sign-in ticket is built. */
export const Session = type({ user: "null" });
export type Session = typeof Session.infer;
