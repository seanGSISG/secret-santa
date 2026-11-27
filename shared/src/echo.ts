import { type } from "arktype";

/**
 * The body of `POST /api/echo`. The route proves that the API validates a body.
 * `onUndeclaredKey("reject")`: a field that this schema does not name makes the request invalid.
 */
export const EchoMessage = type({ message: "string >= 1" }).onUndeclaredKey("reject");
export type EchoMessage = typeof EchoMessage.infer;
