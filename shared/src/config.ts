import { configure } from "arktype";

// Runs before any schema of this package is defined, because `index.ts` imports this module first.
// jitless: the schemas also run in the browser, under a content security policy that does not allow eval.
configure({ jitless: true });
