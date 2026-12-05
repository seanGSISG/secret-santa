import { type } from "arktype";

const Settings = type({
  // The deployment under test, for example https://v2-abc123-lsdmt.vercel.app.
  JOURNEY_URL: "string.url",
  // The database of that deployment: the journey reads the mail from its `outbox` table.
  PREVIEW_DATABASE_URL: "/^postgres(ql)?:\\/\\//",
  // The Protection Bypass for Automation of the Vercel project, when the deployment is protected.
  "VERCEL_AUTOMATION_BYPASS_SECRET?": "string",
});

const parsed = Settings(process.env);
if (parsed instanceof type.errors) {
  throw new Error(`The settings of the journey are not valid.\n${parsed.summary}`);
}

/** The settings of the journey, read once from the environment. No value is ever printed. */
export const settings = {
  url: parsed.JOURNEY_URL.replace(/\/+$/, ""),
  databaseUrl: parsed.PREVIEW_DATABASE_URL,
  bypassSecret: parsed.VERCEL_AUTOMATION_BYPASS_SECRET ?? "",
};
