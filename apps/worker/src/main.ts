import { hostname } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { Worker } from "bullmq";
import { loadConfig } from "@xianyu/config";
import { JobRunRepository, createDatabase } from "@xianyu/db";
import { createLogger } from "@xianyu/observability";
import { DEMO_JOB_QUEUE, createRedisConnection } from "@xianyu/queue";

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
const workerId = `${hostname()}-${process.pid}`;
const leaseMs = 30_000;
const { db, sql } = createDatabase(config.DATABASE_URL);
const repository = new JobRunRepository(db);
const connection = createRedisConnection(config.REDIS_URL);

const worker = new Worker<{ jobRunId: string }>(
  DEMO_JOB_QUEUE,
  async (bullJob) => {
    const existing = await repository.find(bullJob.data.jobRunId);
    if (!existing) throw new Error(`Job run not found: ${bullJob.data.jobRunId}`);
    if (["COMPLETED", "CANCELLED"].includes(existing.status)) return existing.status;

    await repository.acquireLease(existing.id, workerId, leaseMs);
    let cursor = existing.lastCheckpoint?.cursor ?? existing.processedItems;
    let sequence = existing.lastCheckpoint?.sequence ?? 0;

    try {
      while (cursor < existing.totalItems) {
        const current = await repository.find(existing.id);
        if (!current) throw new Error(`Job run disappeared: ${existing.id}`);
        if (current.status === "CANCELLATION_REQUESTED") {
          await repository.finish(existing.id, "CANCELLED");
          logger.info({ jobRunId: existing.id, cursor }, "Job cancelled at a safe checkpoint");
          return "CANCELLED";
        }

        await sleep(150);
        cursor += 1;
        sequence += 1;
        await repository.checkpoint({
          jobRunId: existing.id,
          workerId,
          sequence,
          step: cursor === existing.totalItems ? "FINALIZE" : "PROCESS_ITEMS",
          cursor,
          data: { lastProcessedItem: cursor, resumedFrom: existing.lastCheckpoint?.cursor ?? 0 },
          leaseMs,
        });
        await bullJob.updateProgress(Math.round((cursor / existing.totalItems) * 100));
      }
      await repository.finish(existing.id, "COMPLETED");
      logger.info({ jobRunId: existing.id }, "Job completed");
      return "COMPLETED";
    } catch (error) {
      await repository.finish(
        existing.id,
        "FAILED",
        error instanceof Error ? error.message : String(error),
      );
      throw error;
    }
  },
  { connection, concurrency: 2 },
);

const heartbeat = setInterval(() => {
  void repository
    .upsertWorkerHeartbeat(workerId, DEMO_JOB_QUEUE, { pid: process.pid, hostname: hostname() })
    .catch((error: unknown) => logger.error({ error }, "Failed to persist worker heartbeat"));
}, 10_000);
heartbeat.unref();
await repository.upsertWorkerHeartbeat(workerId, DEMO_JOB_QUEUE, {
  pid: process.pid,
  hostname: hostname(),
});

worker.on("completed", (job) => logger.info({ bullJobId: job.id }, "BullMQ job completed"));
worker.on("failed", (job, error) =>
  logger.error({ bullJobId: job?.id, error }, "BullMQ job failed"),
);
worker.on("error", (error) => logger.error({ error }, "Worker error"));

const close = async (signal: string) => {
  logger.info({ signal }, "Shutting down worker");
  clearInterval(heartbeat);
  await worker.close();
  await connection.quit();
  await sql.end();
  process.exit(0);
};

process.on("SIGINT", () => void close("SIGINT"));
process.on("SIGTERM", () => void close("SIGTERM"));
logger.info({ workerId, queue: DEMO_JOB_QUEUE }, "Worker started");
