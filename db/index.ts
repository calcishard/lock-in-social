import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";

export function databaseConfig(env: Partial<NodeJS.ProcessEnv>) {
  const preview = env.VERCEL_ENV === "preview";
  const url = preview ? env.STAGING_TURSO_DATABASE_URL : env.TURSO_DATABASE_URL;
  const authToken = preview
    ? env.STAGING_TURSO_AUTH_TOKEN
    : env.TURSO_AUTH_TOKEN;
  if (!url || ((preview || env.VERCEL) && !authToken))
    throw new Error("Missing database configuration for this environment.");
  if ((preview || env.VERCEL) && !/^(libsql|https):\/\//.test(url))
    throw new Error("Vercel requires a persistent remote database.");
  if (
    preview &&
    env.TURSO_DATABASE_URL &&
    new URL(url).hostname === new URL(env.TURSO_DATABASE_URL).hostname
  )
    throw new Error("Preview must use a separate Turso database.");
  return { url, authToken };
}

let client: Client | undefined;
export function getClient() {
  if (!client) client = createClient(databaseConfig(process.env));
  return client;
}

export function getDb() {
  return drizzle(getClient(), { schema });
}
