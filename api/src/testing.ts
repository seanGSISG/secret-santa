import type { Env } from "./env";
import { MemoryMailTransport } from "./mail/memory";

/**
 * The settings of the API for tests: the memory database of the file, a fixed secret, and
 * the local origin of the web app. Nothing here is a real credential.
 */
export const testSettings: Env = {
  nodeEnv: "test",
  port: 3001,
  appUrl: "http://localhost:5173",
  secret: "test-secret-of-the-api-tests-0123456789",
  clientIpHeader: "",
  mail: {
    transport: "memory",
    azureTenantId: "",
    azureClientId: "",
    azureClientSecret: "",
    from: "",
  },
  dbDriver: "pglite",
  databaseUrl: "",
};

/** A mail transport that prints nothing: tests read the mails from `outbox`. */
export const quietMail = () => new MemoryMailTransport(false);
