import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { loadConfig } from "../../packages/config/src/index.js";
import { buildApp } from "../../apps/api/src/app.js";

const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for API readiness integration tests");
if (!redisUrl) throw new Error("REDIS_URL is required for API readiness integration tests");

const app = buildApp(
  loadConfig({
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    BUILD_COMMIT: `readiness-test-${randomUUID()}`,
    LOG_LEVEL: "error",
  }),
);

describe("API readiness integration", () => {
  afterAll(async () => {
    await app.close();
  });

  it("returns a finite 503 response when no matching Worker heartbeat exists", async () => {
    const response = await app.inject({ method: "GET", url: "/health/ready" });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      status: "degraded",
      checks: { postgres: "ok", redis: "ok", worker: "error" },
    });
  });
});
