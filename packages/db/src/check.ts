import { sql as drizzleSql } from "drizzle-orm";
import { createDatabase } from "./client.js";

const databaseUrl = process.env.DATABASE_URL ?? "postgres://xianyu:xianyu@127.0.0.1:5432/xianyu";
const { db, sql } = createDatabase(databaseUrl, 1);

try {
  await db.execute(drizzleSql`select 1 as healthy`);
  console.log("Database connection is healthy");
} finally {
  await sql.end();
}
