import { Hono } from "hono";
import type { Auth } from "../auth/auth";
import type { Db } from "../db/client";
import type { Env } from "../env";
import type { RateLimiter } from "../http/rate-limit";
import type { MailTransport } from "../mail/transport";
import { authRoutes } from "./auth";
import { drawRoutes } from "./draw";
import { exchangeRoutes } from "./exchange";
import { healthRoutes } from "./health";
import { meRoutes } from "./me";
import { revealRoutes } from "./reveal";

/** All routes of the API. The server mounts them under `/api`. */
export function apiRoutes(deps: {
  db: Db;
  auth: Auth;
  limiter: RateLimiter;
  appUrl: string;
  clientIpHeader: string;
  mail: MailTransport;
  settings: Env;
}) {
  const api = new Hono();
  api.route("/", healthRoutes(deps.db));
  api.route("/", meRoutes({ db: deps.db, auth: deps.auth }));
  api.route("/", exchangeRoutes(deps));
  api.route("/", drawRoutes(deps));
  api.route("/", revealRoutes({ db: deps.db, auth: deps.auth }));
  api.route("/", authRoutes({ ...deps }));
  return api;
}
