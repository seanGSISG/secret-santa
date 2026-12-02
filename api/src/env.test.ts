import { describe, expect, it } from "vitest";
import { readEnv } from "./env";

describe("the settings of the API", () => {
  it("uses port 3001 when PORT is not set", () => {
    expect(readEnv({ PATH: "/usr/bin" })).toMatchObject({ port: 3001 });
    expect(readEnv({ PORT: "4000" })).toMatchObject({ port: 4000 });
  });

  it("throws a message for the person when PORT is not a number", () => {
    expect(() => readEnv({ PORT: "http" })).toThrow(/PORT/);
  });

  it("uses the pglite driver and no database address when nothing is set", () => {
    expect(readEnv({ PATH: "/usr/bin" })).toEqual({
      port: 3001,
      dbDriver: "pglite",
      databaseUrl: "",
    });
  });

  it("reads the driver and the address of the database", () => {
    for (const driver of ["neon-http", "postgres"] as const) {
      expect(
        readEnv({ DB_DRIVER: driver, DATABASE_URL: "postgres://db.example.com:5432/app" }),
      ).toMatchObject({
        dbDriver: driver,
        databaseUrl: "postgres://db.example.com:5432/app",
      });
    }
  });

  it("throws and names the two drivers when an address is set without a driver", () => {
    expect(() => readEnv({ DATABASE_URL: "postgres://db.example.com:5432/app" })).toThrow(
      /DB_DRIVER.*'neon-http'.*'postgres'/,
    );
  });

  it("throws when a driver is not one of the three", () => {
    expect(() => readEnv({ DB_DRIVER: "mysql" })).toThrow(/DB_DRIVER/);
  });

  it.each(["http://db.example.com", "postgresq://db.example.com"])(
    "throws when the address of the database starts with neither postgres protocol: %s",
    (url) => {
      expect(() => readEnv({ DB_DRIVER: "postgres", DATABASE_URL: url })).toThrow(/postgres/);
    },
  );

  it("accepts both postgres protocols in the address", () => {
    expect(
      readEnv({ DB_DRIVER: "postgres", DATABASE_URL: "postgresql://db:5432/app" }),
    ).toMatchObject({
      databaseUrl: "postgresql://db:5432/app",
    });
  });

  it("throws in production when the driver is pglite", () => {
    expect(() => readEnv({ NODE_ENV: "production" })).toThrow(/pglite/);
  });

  it("throws in production when the driver has no address", () => {
    expect(() => readEnv({ NODE_ENV: "production", DB_DRIVER: "postgres" })).toThrow(
      /DATABASE_URL/,
    );
  });

  it("accepts a complete database setting in production", () => {
    expect(
      readEnv({
        NODE_ENV: "production",
        DB_DRIVER: "postgres",
        DATABASE_URL: "postgres://db:5432/app",
      }),
    ).toMatchObject({ dbDriver: "postgres" });
  });
});
