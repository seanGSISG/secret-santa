import { type } from "arktype";

/** The answer of `GET /api/health` when the API and its database work. */
export const Health = type({ status: "'ok'", database: "'ok'" });
export type Health = typeof Health.infer;
