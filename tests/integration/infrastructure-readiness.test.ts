import { afterAll, describe, expect, it } from "vitest";
import { createDatabase } from "../../packages/db/src/index.js";
import { createRedisConnection } from "../../packages/queue/src/index.js";

const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for infrastructure integration tests");
if (!redisUrl) throw new Error("REDIS_URL is required for infrastructure integration tests");

const database = createDatabase(databaseUrl, 1);
const redis = createRedisConnection(redisUrl);

describe("required infrastructure integration", () => {
  afterAll(async () => {
    await redis.quit();
    await database.sql.end();
  });

  it("executes a real PostgreSQL query", async () => {
    const [result] = await database.sql`select 1::int as value`;
    expect(result?.value).toBe(1);
  });

  it("executes a real Redis command", async () => {
    expect(await redis.ping()).toBe("PONG");
  });
});
