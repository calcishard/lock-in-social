import { migrate } from "drizzle-orm/libsql/migrator";
import { getClient, getDb } from "../db";
try {
  await migrate(getDb(), { migrationsFolder: "./drizzle" });
  console.log("Database migrations complete.");
} finally {
  getClient().close();
}
