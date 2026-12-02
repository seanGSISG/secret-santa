/**
 * Formats one error for the log: the name, the message with the text from `params:` on removed
 * (Drizzle puts the parameters of the failed statement there, and a value of a person or a token
 * must not reach the log), and the first five lines of the stack.
 *
 * @example
 * console.error(formatErrorForLog(error));
 */
export function formatErrorForLog(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const message = error.message.replace(/\s*params:[\s\S]*$/, "");
  // The first line of `error.stack` repeats the raw message, so the frames start at line two.
  const stack = (error.stack ?? "").split("\n").slice(1, 6).join("\n");
  return stack === "" ? `${error.name}: ${message}` : `${error.name}: ${message}\n${stack}`;
}
