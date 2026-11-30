import { Hono } from "hono";
import type { Auth } from "../auth/auth";
import type { Db } from "../db/client";
import type { RateLimiter } from "../http/rate-limit";
import { authRoutes } from "./auth";
import { healthRoutes } from "./health";
import { meRoutes } from "./me";

/** All routes of the API. The server mounts them under `/api`. */
export function apiRoutes(deps: { db: Db; auth: Auth; limiter: RateLimiter; appUrl: string }) {
  const api = new Hono();
  api.route("/", healthRoutes(deps.db));
  api.route("/", meRoutes({ db: deps.db, auth: deps.auth }));
  api.route("/", authRoutes({ auth: deps.auth, limiter: deps.limiter, appUrl: deps.appUrl }));
  return api;
}
