import { ArkErrors, type Type } from "arktype";

/**
 * Calls one route of the API and checks the answer with a schema from `@secret-santa/shared`.
 * The path is relative, because the browser and the API share one origin: a proxy in development,
 * a rewrite on Vercel in production.
 *
 * @example
 * const session = await get("/me", Session);
 */
export async function get<T extends Type>(path: string, schema: T): Promise<T["infer"]> {
  const response = await fetch(`/api${path}`, { headers: { accept: "application/json" } });
  if (!response.ok) {
    throw new Error(`The API answered ${response.status} to GET /api${path}.`);
  }

  const answer: unknown = await response.json();
  const parsed = schema(answer);
  if (parsed instanceof ArkErrors) {
    throw new Error(`The answer of GET /api${path} is not valid. ${parsed.summary}`);
  }
  return parsed;
}
