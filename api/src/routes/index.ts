import { Hono } from "hono";
import type { Db } from "../db/client";
import { echoRoutes } from "./echo";
import { healthRoutes } from "./health";
import { meRoutes } from "./me";

/** All routes of the API. The server mounts them under `/api`. */
export function apiRoutes(db: Db) {
  const api = new Hono();
  api.route("/", healthRoutes(db));
  api.route("/", meRoutes());
  api.route("/", echoRoutes());
  return api;
}
