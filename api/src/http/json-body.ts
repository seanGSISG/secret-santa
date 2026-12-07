import { ArkErrors, type Type } from "arktype";
import type { Context, TypedResponse } from "hono";
import { validator } from "hono/validator";
import { errorsOf } from "../i18n";

/**
 * Middleware for one route. It reads the JSON body and checks it with a schema from `@secret-santa/shared`.
 * A body that is not valid stops the request here: the answer is 400 with `{ message }`, where the
 * message says what is wrong.
 *
 * @example
 * app.post("/auth/link", jsonBody(SignInLinkRequest), (c) => c.json({ ok: true }));
 */
export function jsonBody<S extends Type>(schema: S) {
  return validator("json", (value: unknown, c): S["infer"] | TypedResponse => {
    const parsed = schema(value);
    if (parsed instanceof ArkErrors) {
      return c.json({ message: invalidMessage(c, parsed) }, 400);
    }
    return parsed;
  });
}

/**
 * The message of a body or a query that its schema refused, in the language of the request:
 * the English summary of the schema, or the paths of the refused fields (`budgetMinor`,
 * `hints[0]`), each once.
 */
export function invalidMessage(c: Context, errors: ArkErrors): string {
  const fields = [...new Set(errors.map((error) => error.propString).filter(Boolean))];
  return errorsOf(c).invalidBody(errors.summary, fields);
}
