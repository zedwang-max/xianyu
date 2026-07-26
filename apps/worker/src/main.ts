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

interface WorkspaceJobData {
  jobRunId: string;
  workspaceId: string;
}

const worker = new Worker<WorkspaceJobData>(
  DEMO_JOB_QUEUE,
  async (bullJob) => {
    const correlationId = String(bullJob.id ?? bullJob.data.jobRunId);
    const claim = await repository.acquireLease({
      jobRunId: bullJob.data.jobRunId,
      workspaceId: bullJob.data.workspaceId,
      workerId,
      leaseMs,
      correlationId,
    });
    if (!claim) return "NOT_CLAIMED";
    const existing = await repository.find(claim.id, bullJob.data.workspaceId);
    if (!existing) throw new Error(`Claimed job run not found: ${claim.id}`);
    let cursor = existing.lastCheckpoint?.cursor ?? existing.processedItems;
    let sequence = existing.lastCheckpoint?.sequence ?? 0;
    const leaseContext = {
      jobRunId: existing.id,
      workspaceId: existing.workspaceId,
      workerId,
      fencingToken: claim.fencingToken,
      actorId: workerId,
      correlationId,
    };

    try {
      while (cursor < existing.totalItems) {
        const current = await repository.find(existing.id, existing.workspaceId);
        if (!current) throw new Error(`Job run disappeared: ${existing.id}`);
        if (current.status === "CANCELLATION_REQUESTED") {
          const cancelled = await repository.finish({
            ...leaseContext,
            status: "CANCELLED",
          });
          if (!cancelled) return "STALE_CANCELLATION";
          logger.info({ jobRunId: existing.id, cursor }, "Job cancelled at a safe checkpoint");
          return "CANCELLED";
        }

        await sleep(150);
        cursor += 1;
        sequence += 1;
        const checkpointed = await repository.checkpoint({
          ...leaseContext,
          sequence,
          step: cursor === existing.totalItems ? "FINALIZE" : "PROCESS_ITEMS",
          cursor,
          data: { lastProcessedItem: cursor, resumedFrom: existing.lastCheckpoint?.cursor ?? 0 },
          leaseMs,
        });
        if (!checkpointed) return "STALE_CHECKPOINT";
        await bullJob.updateProgress(Math.round((cursor / existing.totalItems) * 100));
      }
      const completed = await repository.finish({
        ...leaseContext,
        status: "COMPLETED",
      });
      if (!completed) return "STALE_COMPLETION";
      logger.info({ jobRunId: existing.id }, "Job completed");
      return "COMPLETED";
    } catch (error) {
      await repository.finish({
        ...leaseContext,
        status: "FAILED",
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  },
  { connection, concurrency: 2 },
);

const catalogWorker = new Worker<WorkspaceJobData>(
  CATALOG_IMPORT_QUEUE,
  async (bullJob) => {
    const correlationId = String(bullJob.id ?? bullJob.data.jobRunId);
    const claim = await repository.acquireLease({
      jobRunId: bullJob.data.jobRunId,
      workspaceId: bullJob.data.workspaceId,
      workerId,
      leaseMs,
      correlationId,
    });
    if (!claim) return "NOT_CLAIMED";
    const existing = await repository.find(claim.id, bullJob.data.workspaceId);
    if (!existing) throw new Error(`Claimed job run not found: ${claim.id}`);
    const batch = await catalogRepository.findImportByJobRun(existing.id, existing.workspaceId);
    if (!batch) throw new Error(`Catalog import batch not found: ${existing.id}`);

    const parsed = parseCatalogCsv(new TextEncoder().encode(batch.sourceContent));
    let cursor = existing.lastCheckpoint?.cursor ?? existing.processedItems;
    let sequence = existing.lastCheckpoint?.sequence ?? 0;
    const batchSize = 50;
    const leaseContext = {
      jobRunId: existing.id,
      workspaceId: existing.workspaceId,
      workerId,
      fencingToken: claim.fencingToken,
      actorId: workerId,
      correlationId,
    };

    try {
      while (cursor < parsed.entries.length) {
        const current = await repository.find(existing.id, existing.workspaceId);
        if (!current) throw new Error(`Job run disappeared: ${existing.id}`);
        if (current.status === "CANCELLATION_REQUESTED") {
          const cancelled = await catalogRepository.finishImport({
            ...leaseContext,
            batchId: batch.id,
            status: "CANCELLED",
          });
          if (!cancelled) return "STALE_CANCELLATION";
          return "CANCELLED";
        }
        const entries = parsed.entries.slice(cursor, cursor + batchSize);
        const errors = entries.flatMap((entry) => (entry.valid ? [] : [...entry.errors]));
        cursor += entries.length;
        sequence += 1;
        const checkpointed = await catalogRepository.processChunk({
          batchId: batch.id,
          ...leaseContext,
          leaseMs,
          sequence,
          cursor,
          entries,
          errorReportAppend: buildCatalogErrorReport(errors, false),
        });
        if (!checkpointed) return "STALE_CHECKPOINT";
        await bullJob.updateProgress(Math.round((cursor / parsed.entries.length) * 100));
      }
      const completed = await catalogRepository.finishImport({
        ...leaseContext,
        batchId: batch.id,
        status: "COMPLETED",
      });
      if (!completed) return "STALE_COMPLETION";
      logger.info({ importBatchId: batch.id, jobRunId: existing.id }, "Catalog import completed");
      return "COMPLETED";
    } catch (error) {
      await catalogRepository.finishImport({
        ...leaseContext,
        batchId: batch.id,
        status: "FAILED",
        errorMessage: error instanceof Error ? error.message : String(error),
      });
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
