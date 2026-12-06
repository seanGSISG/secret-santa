import type { BeforeSendEvent } from "@vercel/analytics/react";

/**
 * A page view with its address cut to the origin and path: the query and the hash are dropped
 * before the event leaves the browser, because they can carry an invite token
 * (`/join?token=…`) or a return address (`/sign-in?next=…`).
 */
export const pathOnly = (event: BeforeSendEvent): BeforeSendEvent => {
  const url = new URL(event.url);
  return { ...event, url: `${url.origin}${url.pathname}` };
};
