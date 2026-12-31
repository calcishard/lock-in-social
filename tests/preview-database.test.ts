import test from "node:test";
import assert from "node:assert/strict";
import { databaseConfig } from "@/db";

test("Vercel preview never falls back to the production database", () => {
  const env = {
    VERCEL: "1",
    VERCEL_ENV: "preview",
    TURSO_DATABASE_URL: "libsql://primary.test",
    TURSO_AUTH_TOKEN: "primary",
    STAGING_TURSO_DATABASE_URL: "libsql://staging.test",
    STAGING_TURSO_AUTH_TOKEN: "staging",
  };
  assert.deepEqual(databaseConfig(env), {
    url: "libsql://staging.test",
    authToken: "staging",
  });
  assert.deepEqual(databaseConfig({ ...env, VERCEL_ENV: "production" }), {
    url: "libsql://primary.test",
    authToken: "primary",
  });
  for (const change of [
    { STAGING_TURSO_DATABASE_URL: "" },
    { STAGING_TURSO_AUTH_TOKEN: "" },
    { STAGING_TURSO_DATABASE_URL: "https://primary.test/" },
    { STAGING_TURSO_DATABASE_URL: "file:local.db" },
  ])
    assert.throws(() => databaseConfig({ ...env, ...change }));
});
