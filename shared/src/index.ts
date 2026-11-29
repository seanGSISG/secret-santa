// This import must stay first. See `config.ts`.
import "./config";

// Each name exports the schema and its type: `Session` is a value and also the type of its answer.
export { MagicLinkVerifyQuery, ProfileBody, SignInLinkRequest } from "./auth";
export { Health } from "./health";
export { Profile, Session } from "./session";
