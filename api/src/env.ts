import { ArkErrors, type } from "arktype";

const Env = type({
  PORT: "string.integer = '3001'",
});

/** The settings of the API: `port` is the port of the server. */
export type Env = { port: number };

/**
 * Reads the settings of the API from the environment. `PORT` is 3001 when it is not set.
 * It throws when a value is not valid, so that the API does not start with a wrong setting.
 *
 * @example
 * const env = readEnv(process.env);
 */
export function readEnv(source: Record<string, string | undefined>): Env {
  const parsed = Env(source);
  if (parsed instanceof ArkErrors) {
    throw new Error(`The environment of the API is not valid.\n${parsed.summary}`);
  }
  return { port: Number(parsed.PORT) };
}
