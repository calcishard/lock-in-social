import { migrate } from "drizzle-orm/libsql/migrator";
import { backfillSocialSummaries } from "../app/server/social-summary";
import { getClient, getDb } from "../db";
try {
  await migrate(getDb(), { migrationsFolder: "./drizzle" });
  await backfillSocialSummaries();
  console.log("Database migrations complete.");
} finally {
  getClient().close();
}
