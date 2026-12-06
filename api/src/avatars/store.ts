import type { CharacterAvatar } from "@secret-santa/shared";
import { BlobNotFoundError, get } from "@vercel/blob";
import type { Env } from "../env";

/** One read of an avatar image: the image itself, or "not modified" for the ETag the client sent. */
export type AvatarImage =
  | {
      status: 200;
      body: ReadableStream<Uint8Array>;
      contentType: string;
      etag: string;
    }
  | { status: 304; etag: string };

/**
 * Where the images of the character avatars live. `enabled` is false when the deployment has no
 * avatar storage; `get` then answers null for every id, and so does a store without that file.
 */
export interface AvatarStore {
  readonly enabled: boolean;
  get(id: CharacterAvatar, ifNoneMatch?: string): Promise<AvatarImage | null>;
}

/** The store of a deployment with no avatar storage (development, tests, Docker by default). */
export const noAvatarStore: AvatarStore = {
  enabled: false,
  get: async () => null,
};

/** The path of the image of one character avatar in the store. */
export const avatarPath = (id: CharacterAvatar) => `avatars/characters/${id}.webp`;

/**
 * The avatar store in a private Vercel Blob store, read with its read-write token. The token
 * never leaves the API: the browser gets the image from `GET /api/avatars/:id`.
 *
 * @example
 * const store = blobAvatarStore(process.env.BLOB_READ_WRITE_TOKEN);
 * const image = await store.get("rudolph");
 */
export function blobAvatarStore(token: string): AvatarStore {
  return {
    enabled: true,
    async get(id, ifNoneMatch) {
      try {
        const result = await get(avatarPath(id), { access: "private", token, ifNoneMatch });
        if (!result) return null;
        if (result.statusCode === 304) return { status: 304, etag: result.blob.etag };
        return {
          status: 200,
          body: result.stream,
          contentType: result.blob.contentType,
          etag: result.blob.etag,
        };
      } catch (error) {
        // A missing file is a 404 of the route; every other error (a bad token, the service
        // down) goes to the error handler of the app, which logs it.
        if (error instanceof BlobNotFoundError) return null;
        throw error;
      }
    },
  };
}

/** The avatar store the settings ask for: Vercel Blob when its token is set, else none. */
export const avatarStoreFromEnv = (env: Env): AvatarStore =>
  env.blobReadWriteToken === "" ? noAvatarStore : blobAvatarStore(env.blobReadWriteToken);
