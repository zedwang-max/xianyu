import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDatabase } from "./client.js";

const databaseUrl = process.env.DATABASE_URL ?? "postgres://xianyu:xianyu@127.0.0.1:5432/xianyu";
const { db, sql } = createDatabase(databaseUrl, 1);

try {
  await migrate(db, { migrationsFolder: new URL("../migrations", import.meta.url).pathname });
  console.log("Database migrations completed");
} finally {
  await sql.end();
}
