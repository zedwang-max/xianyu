import { randomUUID } from "node:crypto";
import cors from "@fastify/cors";
import Fastify from "fastify";
import { createDemoJobSchema } from "@xianyu/contracts";
import { JobRunRepository, createDatabase } from "@xianyu/db";
import { createJobRun } from "@xianyu/domain";
import { createLogger } from "@xianyu/observability";
import { PlatformAdapterRegistry } from "@xianyu/platform";
import { DEMO_JOB_QUEUE, createDemoJobQueue } from "@xianyu/queue";
import type { AppConfig } from "@xianyu/config";

export function buildApp(config: AppConfig) {
  const logger = createLogger(config.LOG_LEVEL);
  const app = Fastify({
    loggerInstance: logger,
    genReqId: (request) => {
      const correlationId = request.headers["x-correlation-id"];
      return typeof correlationId === "string" && correlationId.length > 0
        ? correlationId
        : randomUUID();
    },
  });
  const { db, sql } = createDatabase(config.DATABASE_URL);
  const repository = new JobRunRepository(db);
  const { connection, queue } = createDemoJobQueue(config.REDIS_URL);
  const adapterRegistry = new PlatformAdapterRegistry();

  app.register(cors, { origin: config.WEB_ORIGIN });

  app.addHook("onSend", async (request, reply) => {
    await reply.header("x-correlation-id", request.id);
  });

  app.get("/health/live", () => ({
    status: "ok",
    service: "api",
    timestamp: new Date().toISOString(),
  }));

  app.get("/health/ready", async (_request, reply) => {
    const checks: Record<string, "ok" | "error"> = {
      postgres: "error",
      redis: "error",
      worker: "error",
    };
    try {
      await sql`select 1`;
      checks.postgres = "ok";
    } catch (error) {
      app.log.warn({ error }, "PostgreSQL readiness check failed");
    }
    try {
      checks.redis = (await connection.ping()) === "PONG" ? "ok" : "error";
    } catch (error) {
      app.log.warn({ error }, "Redis readiness check failed");
    }
    try {
      const heartbeat = await repository.latestWorkerHeartbeat(DEMO_JOB_QUEUE);
      checks.worker =
        heartbeat && Date.now() - heartbeat.heartbeatAt.getTime() < 30_000 ? "ok" : "error";
    } catch (error) {
      app.log.warn({ error }, "Worker readiness check failed");
    }
    const status = Object.values(checks).every((check) => check === "ok") ? "ok" : "degraded";
    if (status !== "ok") await reply.code(503);
    return { status, service: "api", timestamp: new Date().toISOString(), checks };
  });

  app.get("/api/capabilities", async () => {
    const adapters = await Promise.all(
      adapterRegistry.list().map(async (adapter) => ({
        id: adapter.id,
        capabilities: await adapter.describeCapabilities(),
      })),
    );
    return {
      platformWritesEnabled: config.PLATFORM_WRITES_ENABLED,
      adapters,
      warning: "默认无官方平台权限；不得使用 Cookie、私有接口、爬虫或 RPA 作为替代。",
    };
  });

  app.post("/api/jobs/demo", async (request, reply) => {
    const parsed = createDemoJobSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        code: "INVALID_REQUEST",
        message: "演示任务参数不合法",
        details: parsed.error.flatten(),
        correlationId: request.id,
      });
    }
    const run = createJobRun({ ...parsed.data, type: "demo-resumable-job" });
    await repository.create({
      id: run.id,
      workspaceId: run.workspaceId,
      type: run.type,
      totalItems: run.totalItems,
    });
    await queue.add(
      "process-demo-items",
      { jobRunId: run.id },
      {
        jobId: run.id,
        attempts: 5,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    );
    return reply.code(202).send({ jobRunId: run.id, status: run.status });
  });

  app.get<{ Params: { id: string } }>("/api/jobs/:id", async (request, reply) => {
    const job = await repository.find(request.params.id);
    if (!job) {
      return reply.code(404).send({
        code: "JOB_NOT_FOUND",
        message: "未找到任务",
        correlationId: request.id,
      });
    }
    return job;
  });

  app.post<{ Params: { id: string } }>("/api/jobs/:id/cancel", async (request, reply) => {
    const job = await repository.requestCancellation(request.params.id);
    if (!job) {
      return reply.code(404).send({
        code: "JOB_NOT_FOUND",
        message: "未找到任务",
        correlationId: request.id,
      });
    }
    return reply.code(202).send(job);
  });

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ error }, "Unhandled API error");
    void reply.code(500).send({
      code: "INTERNAL_ERROR",
      message: "服务暂时不可用",
      correlationId: request.id,
    });
  });

  app.addHook("onClose", async () => {
    await queue.close();
    await connection.quit();
    await sql.end();
  });

  return app;
}
