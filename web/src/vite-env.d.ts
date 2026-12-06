/** The build-time settings of the web app that Vite exposes (only names that start with `VITE_`). */
interface ImportMetaEnv {
  /** "1" turns on Vercel Web Analytics; see `components/page-analytics.tsx`. */
  readonly VITE_VERCEL_ANALYTICS?: string;
}
