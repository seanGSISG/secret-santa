import { defineConfig } from "drizzle-kit";

// `bunx drizzle-kit generate` writes the migrations to `api/drizzle` from the schema.
// `DATABASE_URL` is used only by `bunx drizzle-kit migrate`, which applies the migrations to a
// PostgreSQL server. CI does this against a service container.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
