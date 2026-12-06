import {
  type AvatarsAnswer,
  CHARACTER_AVATAR_NAMES,
  CHARACTER_AVATARS,
  CharacterAvatar,
} from "@secret-santa/shared";
import { ArkErrors } from "arktype";
import { Hono } from "hono";
import type { Auth } from "../auth/auth";
import type { AvatarStore } from "../avatars/store";

/** How long a browser keeps an avatar image before it asks again (with its ETag): one day. */
const CACHE_CONTROL = "private, max-age=86400";

/**
 * `GET /api/avatars`: the character avatars this deployment can serve (none without avatar
 * storage). `GET /api/avatars/:id`: the image of one of them. Both need a signed-in person: the
 * images are licensed for this family, not for the public.
 */
export function avatarRoutes(deps: { auth: Auth; avatars: AvatarStore }) {
  const app = new Hono();

  app.get("/avatars", async (c) => {
    const session = await deps.auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json({ message: "Sign in to see the avatars." }, 401);
    }
    const characters = deps.avatars.enabled
      ? CHARACTER_AVATARS.map((id) => ({
          id,
          name: CHARACTER_AVATAR_NAMES[id],
          url: `/api/avatars/${id}`,
        }))
      : [];
    return c.json({ characters } satisfies AvatarsAnswer);
  });

  app.get("/avatars/:id", async (c) => {
    const session = await deps.auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json({ message: "Sign in to see the avatars." }, 401);
    }
    const id = CharacterAvatar(c.req.param("id"));
    if (id instanceof ArkErrors) {
      return c.json({ message: "There is no avatar with this name." }, 404);
    }
    const image = await deps.avatars.get(id, c.req.header("if-none-match"));
    if (!image) {
      return c.json({ message: "There is no avatar with this name." }, 404);
    }
    if (image.status === 304) {
      return c.body(null, 304, { etag: image.etag, "cache-control": CACHE_CONTROL });
    }
    return c.body(image.body, 200, {
      "content-type": image.contentType,
      etag: image.etag,
      "cache-control": CACHE_CONTROL,
    });
  });

  return app;
}
