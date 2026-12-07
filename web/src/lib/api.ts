import { ArkErrors, type Type } from "arktype";
import { locale } from "../i18n";

/**
 * The error of one route of the API that the app shows to the person: the status, the message
 * of the answer (written for the person), and the seconds of `Retry-After` when the API paused
 * the action (429).
 */
export class ApiError extends Error {
  readonly status: number;
  readonly retryAfterSeconds: number | null;
  readonly needsConfirmation: boolean;
  readonly needsNewDraw: boolean;
  /** The pairs or the pins of a draw preview no longer fit the exchange: ask for a new one. */
  readonly stalePreview: boolean;

  constructor(
    status: number,
    message: string,
    retryAfterSeconds: number | null = null,
    needsConfirmation = false,
    needsNewDraw = false,
    stalePreview = false,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
    this.needsConfirmation = needsConfirmation;
    this.needsNewDraw = needsNewDraw;
    this.stalePreview = stalePreview;
  }
}

/**
 * Calls one route of the API and checks the answer with a schema from `@secret-santa/shared`.
 * `Accept-Language` names the language of the app, so that the messages of the API match the
 * screen; `/api/me` stores it, and the mails to this person are in it.
 * The path is relative, because the browser and the API share one origin: a proxy in development,
 * a rewrite on Vercel in production.
 *
 * @example
 * const session = await get("/me", Session);
 */
export async function get<T extends Type>(path: string, schema: T): Promise<T["infer"]> {
  const response = await fetch(`/api${path}`, {
    headers: { accept: "application/json", "accept-language": locale },
  });
  if (!response.ok) {
    throw await apiError(response);
  }

  const answer: unknown = await response.json();
  const parsed = schema(answer);
  if (parsed instanceof ArkErrors) {
    throw new Error(`The answer of GET /api${path} is not valid. ${parsed.summary}`);
  }
  return parsed;
}

/**
 * Sends one change to the API (`POST`, `PUT`, `PATCH`, `DELETE`) and checks the answer, like
 * `get`. A failure throws `ApiError` with the message of the API.
 *
 * @example
 * await send("POST", "/auth/link", { email }, SignInSent);
 */
export async function send<T extends Type>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body: unknown,
  schema: T,
): Promise<T["infer"]> {
  const headers: Record<string, string> = {
    accept: "application/json",
    "accept-language": locale,
  };
  let encodedBody: string | undefined;
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    encodedBody = JSON.stringify(body);
  }
  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: encodedBody,
  });
  if (!response.ok) {
    throw await apiError(response);
  }

  const answer: unknown = await response.json();
  const parsed = schema(answer);
  if (parsed instanceof ArkErrors) {
    throw new Error(`The answer of ${method} /api${path} is not valid. ${parsed.summary}`);
  }
  return parsed;
}

/** Builds the error of one failed answer from its status, its message, and `Retry-After`. */
async function apiError(response: Response): Promise<ApiError> {
  let message = `The API answered ${response.status}.`;
  let needsConfirmation = false;
  let needsNewDraw = false;
  let stalePreview = false;
  try {
    const answer: unknown = await response.json();
    if (typeof answer === "object" && answer !== null) {
      if ("message" in answer && typeof answer.message === "string" && answer.message !== "") {
        message = answer.message;
      }
      if ("needsConfirmation" in answer && answer.needsConfirmation === true) {
        needsConfirmation = true;
      }
      if ("needsNewDraw" in answer && answer.needsNewDraw === true) {
        needsNewDraw = true;
      }
      if ("stalePreview" in answer && answer.stalePreview === true) {
        stalePreview = true;
      }
    }
  } catch {
    // An answer with no JSON body keeps the default message.
  }
  const retryAfter = response.headers.get("Retry-After");
  const retryAfterSeconds =
    retryAfter !== null && /^\d+$/.test(retryAfter) ? Number.parseInt(retryAfter, 10) : null;
  return new ApiError(
    response.status,
    message,
    retryAfterSeconds,
    needsConfirmation,
    needsNewDraw,
    stalePreview,
  );
}
