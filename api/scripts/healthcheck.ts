/**
 * The health check of the Docker image: asks the API on this machine for `/api/health` and exits
 * with 0 when it answers 200, else with 1. The image has no shell and no `wget` or `curl`, so
 * the check runs on Bun itself.
 *
 * @example
 * // In the Dockerfile:
 * // HEALTHCHECK CMD ["/usr/local/bin/bun", "api/scripts/healthcheck.ts"]
 */
const port = process.env.PORT ?? "3001";

try {
  const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
    signal: AbortSignal.timeout(4000),
  });
  process.exit(response.ok ? 0 : 1);
} catch {
  process.exit(1);
}
