import { hostname } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { Worker } from "bullmq";
import { loadConfig } from "@xianyu/config";
import { CatalogRepository, JobRunRepository, createDatabase } from "@xianyu/db";
import { buildCatalogErrorReport, parseCatalogCsv } from "@xianyu/domain";
import { createLogger } from "@xianyu/observability";
import { CATALOG_IMPORT_QUEUE, DEMO_JOB_QUEUE, createRedisConnection } from "@xianyu/queue";

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
const workerId = `${hostname()}-${process.pid}`;
const workerMetadata = {
  pid: process.pid,
  hostname: hostname(),
  buildCommit: config.BUILD_COMMIT,
};
const leaseMs = 30_000;
const { db, sql } = createDatabase(config.DATABASE_URL);
const repository = new JobRunRepository(db);
const catalogRepository = new CatalogRepository(db);
const connection = createRedisConnection(config.REDIS_URL);
const catalogConnection = createRedisConnection(config.REDIS_URL);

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

const catalogWorker = new Worker<{ jobRunId: string }>(
  CATALOG_IMPORT_QUEUE,
  async (bullJob) => {
    const existing = await repository.find(bullJob.data.jobRunId);
    if (!existing) throw new Error(`Job run not found: ${bullJob.data.jobRunId}`);
    if (["COMPLETED", "CANCELLED"].includes(existing.status)) return existing.status;
    const batch = await catalogRepository.findImportByJobRun(existing.id);
    if (!batch) throw new Error(`Catalog import batch not found: ${existing.id}`);

    await repository.acquireLease(existing.id, workerId, leaseMs);
    const parsed = parseCatalogCsv(new TextEncoder().encode(batch.sourceContent));
    let cursor = existing.lastCheckpoint?.cursor ?? existing.processedItems;
    let sequence = existing.lastCheckpoint?.sequence ?? 0;
    const batchSize = 50;

    try {
      while (cursor < parsed.entries.length) {
        const current = await repository.find(existing.id);
        if (!current) throw new Error(`Job run disappeared: ${existing.id}`);
        if (current.status === "CANCELLATION_REQUESTED") {
          await catalogRepository.finishImport(batch.id, existing.id, "CANCELLED");
          return "CANCELLED";
        }
        const entries = parsed.entries.slice(cursor, cursor + batchSize);
        const errors = entries.flatMap((entry) => (entry.valid ? [] : [...entry.errors]));
        cursor += entries.length;
        sequence += 1;
        await catalogRepository.processChunk({
          batchId: batch.id,
          jobRunId: existing.id,
          workspaceId: batch.workspaceId,
          workerId,
          leaseMs,
          sequence,
          cursor,
          entries,
          errorReportAppend: buildCatalogErrorReport(errors, false),
        });
        await bullJob.updateProgress(Math.round((cursor / parsed.entries.length) * 100));
      }
      await catalogRepository.finishImport(batch.id, existing.id, "COMPLETED");
      logger.info({ importBatchId: batch.id, jobRunId: existing.id }, "Catalog import completed");
      return "COMPLETED";
    } catch (error) {
      await catalogRepository.finishImport(
        batch.id,
        existing.id,
        "FAILED",
        error instanceof Error ? error.message : String(error),
      );
      throw error;
    }
  },
  { connection: catalogConnection, concurrency: 1 },
);

const heartbeat = setInterval(() => {
  void repository
    .upsertWorkerHeartbeat(workerId, DEMO_JOB_QUEUE, workerMetadata)
    .catch((error: unknown) => logger.error({ error }, "Failed to persist worker heartbeat"));
}, 10_000);
heartbeat.unref();
await repository.upsertWorkerHeartbeat(workerId, DEMO_JOB_QUEUE, workerMetadata);

worker.on("completed", (job) => logger.info({ bullJobId: job.id }, "BullMQ job completed"));
worker.on("failed", (job, error) =>
  logger.error({ bullJobId: job?.id, error }, "BullMQ job failed"),
);
worker.on("error", (error) => logger.error({ error }, "Worker error"));
catalogWorker.on("error", (error) => logger.error({ error }, "Catalog worker error"));

const close = async (signal: string) => {
  logger.info({ signal }, "Shutting down worker");
  clearInterval(heartbeat);
  await worker.close();
  await catalogWorker.close();
  await connection.quit();
  await catalogConnection.quit();
  await sql.end();
  process.exit(0);
};

process.on("SIGINT", () => void close("SIGINT"));
process.on("SIGTERM", () => void close("SIGTERM"));
logger.info(
  { workerId, queue: DEMO_JOB_QUEUE, buildCommit: config.BUILD_COMMIT },
  "Worker started",
);
