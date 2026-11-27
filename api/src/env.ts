import { ArkErrors, type } from "arktype";

const Env = type({
  PORT: "string.integer = '3001'",
});

/** Settings of the API: `port` is the port of the server. */
function readEnv(source: Record<string, string | undefined>): { port: number } {
  const parsed = Env(source);
  if (parsed instanceof ArkErrors) {
    throw new Error(`The environment of the API is not valid.\n${parsed.summary}`);
  }
  return { port: Number(parsed.PORT) };
}

export const env = readEnv(process.env);
