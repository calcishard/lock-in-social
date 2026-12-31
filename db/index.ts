import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";

let client: Client | undefined;
export function getClient() {
  if (!client) {
    const url = process.env.TURSO_DATABASE_URL;
    const authToken = process.env.TURSO_AUTH_TOKEN;
    if (!url) throw new Error("Set TURSO_DATABASE_URL.");
    if (process.env.VERCEL && !authToken)
      throw new Error("Set TURSO_AUTH_TOKEN for the hosted database.");
    if (
      process.env.VERCEL &&
      !url.startsWith("libsql://") &&
      !url.startsWith("https://")
    )
      throw new Error("Vercel requires a persistent remote database.");
    client = createClient({ url, authToken });
  }
  return client;
}

export function getDb() {
  return drizzle(getClient(), { schema });
}
