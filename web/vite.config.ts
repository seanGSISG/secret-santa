import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const port = 5173;

/**
 * Security headers for the pages in development. A browser takes the content security policy from
 * the page, not from the answers of the API. So this policy must allow what the development server
 * of Vite needs: the hot reload over WebSocket, the styles that Vite injects into the page, and
 * the inline script that `@vitejs/plugin-react` injects for React Fast Refresh.
 * The production build has no inline script, so the production policy can be strict.
 * The production headers for the pages come with the deployment (ticket 04).
 */
const developmentSecurityHeaders = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: blob: https:",
    `connect-src 'self' ws://localhost:${port} ws://127.0.0.1:${port}`,
  ].join("; "),
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "SAMEORIGIN",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
};

export default defineConfig({
  plugins: [
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
      // Today is the home screen: its code comes with the main bundle, so that it does not wait
      // for one more round trip on a slow phone connection. The other screens load on demand.
      codeSplittingOptions: {
        splitBehavior: ({ routeId }) =>
          routeId === "/_app" || routeId === "/_app/" ? [] : undefined,
      },
    }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    port,
    // A busy port is an error. The server must not ask a question on the terminal.
    strictPort: true,
    // The browser talks to one origin. Vite hands the API routes to the API server.
    proxy: { "/api": "http://localhost:3001" },
    headers: developmentSecurityHeaders,
  },
});
