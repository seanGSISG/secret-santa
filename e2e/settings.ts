import { type } from "arktype";

const Settings = type({
  // The PostgreSQL database of the app under test: the journey starts the app on it and reads
  // the mail from its `outbox` table. Its own name, so that a `DATABASE_URL` of the shell is
  // never the database of a run.
  JOURNEY_DATABASE_URL: "/^postgres(ql)?:\\/\\//",
});

const parsed = Settings(process.env);
if (parsed instanceof type.errors) {
  // The name only: the summary of ArkType repeats the rejected value, and a connection string
  // holds a password.
  throw new Error(
    "The settings of the journey are not valid: JOURNEY_DATABASE_URL must start with postgres:// or postgresql://.",
  );
}

/** The settings of the journey, read once from the environment. No value is ever printed. */
export const settings = {
  // The origin of the app that `playwright.config.ts` starts. Not the port of `just dev`, so
  // that both can run at the same time.
  url: "http://localhost:3002",
  databaseUrl: parsed.JOURNEY_DATABASE_URL,
};
