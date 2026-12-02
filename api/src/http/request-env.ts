/**
 * The request environment that the server passes to `app.fetch`: the address of the TCP
 * connection, when the runtime knows it.
 */
export type RequestEnv = { remoteAddress?: string };

/** The Hono environment of the API. Routes read `c.env.remoteAddress`. */
export type AppEnv = { Bindings: RequestEnv };
