import { ArkErrors, type Type } from "arktype";
import type { TypedResponse } from "hono";
import { validator } from "hono/validator";

/**
 * Middleware for one route. It reads the JSON body and checks it with a schema from `@secret-santa/shared`.
 * A body that is not valid stops the request here: the answer is 400 with `{ message }`, where the
 * message says what is wrong.
 *
 * @example
 * app.post("/echo", jsonBody(EchoMessage), (c) => c.json(c.req.valid("json")));
 */
export function jsonBody<S extends Type>(schema: S) {
  return validator("json", (value: unknown, c): S["infer"] | TypedResponse => {
    const parsed = schema(value);
    if (parsed instanceof ArkErrors) {
      return c.json({ message: parsed.summary }, 400);
    }
    return parsed;
  });
}
