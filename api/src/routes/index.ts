import { Hono } from "hono";
import type { Auth } from "../auth/auth";
import type { AvatarStore } from "../avatars/store";
import type { Db } from "../db/client";
import type { Env } from "../env";
import type { RateLimiter } from "../http/rate-limit";
import type { LinkPreviewDeps } from "../link-preview/fetch-preview";
import type { MailTransport } from "../mail/transport";
import { afterDrawRoutes } from "./after-draw";
import { authRoutes } from "./auth";
import { avatarRoutes } from "./avatars";
import { drawRoutes } from "./draw";
import { elfMailRoutes } from "./elf-mail";
import { exchangeRoutes } from "./exchange";
import { healthRoutes } from "./health";
import { ideaRoutes } from "./idea";
import { meRoutes } from "./me";
import { revealRoutes } from "./reveal";
import { shopRoutes } from "./shop";

/** All routes of the API. The server mounts them under `/api`. */
export function apiRoutes(deps: {
  db: Db;
  auth: Auth;
  limiter: RateLimiter;
  appUrl: string;
  clientIpHeader: string;
  mail: MailTransport;
  settings: Env;
  /** The clock of the limits of the ideas. The real one is the default; a test passes a fake one. */
  now?: () => number;
  /** The parts of the fetch of a link that a test replaces. */
  linkPreview?: LinkPreviewDeps;
  /** Where the images of the character avatars live. */
  avatars: AvatarStore;
}) {
  const api = new Hono();
  api.route("/", healthRoutes(deps.db));
  api.route(
    "/",
    meRoutes({ db: deps.db, auth: deps.auth, organizerEmails: deps.settings.organizerEmails }),
  );
  api.route("/", exchangeRoutes(deps));
  api.route("/", drawRoutes(deps));
  api.route("/", afterDrawRoutes(deps));
  api.route(
    "/",
    ideaRoutes({ db: deps.db, auth: deps.auth, now: deps.now, linkPreview: deps.linkPreview }),
  );
  api.route("/", revealRoutes(deps));
  api.route("/", shopRoutes({ db: deps.db, auth: deps.auth }));
  api.route("/", elfMailRoutes(deps));
  api.route("/", avatarRoutes({ auth: deps.auth, avatars: deps.avatars }));
  api.route("/", authRoutes({ ...deps, organizerEmails: deps.settings.organizerEmails }));
  return api;
}
