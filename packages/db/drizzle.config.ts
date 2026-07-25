import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgres://xianyu:xianyu@127.0.0.1:5432/xianyu",
  },
  strict: true,
  verbose: true,
});
