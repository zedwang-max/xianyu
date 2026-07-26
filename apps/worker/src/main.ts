import { hostname } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { Worker } from "bullmq";
import { loadConfig } from "@xianyu/config";
import { CatalogRepository, JobRunRepository, createDatabase } from "@xianyu/db";
import { buildCatalogErrorReport, parseCatalogCsv } from "@xianyu/domain";
import { createLogger } from "@xianyu/observability";
import {
  CATALOG_IMPORT_QUEUE,
  DEMO_JOB_QUEUE,
  JOB_LEASE_MS,
  JOB_REAPER_INTERVAL_MS,
  createCatalogImportQueue,
  createDemoJobQueue,
  createRedisConnection,
  type WorkspaceJobData,
} from "@xianyu/queue";
import {
  RetryableJobClaimError,
  requeueExpiredJobs,
  resolveCatalogFinish,
  resolveJobFinish,
  resolveRejectedCatalogWrite,
  resolveRejectedJobWrite,
  resolveUnclaimedJob,
} from "./job-liveness.js";

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
const workerId = `${hostname()}-${process.pid}`;
const workerMetadata = {
  pid: process.pid,
  hostname: hostname(),
  buildCommit: config.BUILD_COMMIT,
};
const leaseMs = JOB_LEASE_MS;
const { db, sql } = createDatabase(config.DATABASE_URL);
const repository = new JobRunRepository(db);
const catalogRepository = new CatalogRepository(db);
const connection = createRedisConnection(config.REDIS_URL);
const catalogConnection = createRedisConnection(config.REDIS_URL);
const demoRecoveryQueue = createDemoJobQueue(config.REDIS_URL);
const catalogRecoveryQueue = createCatalogImportQueue(config.REDIS_URL);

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
    if (!claim) {
      return resolveUnclaimedJob(repository, {
        jobRunId: bullJob.data.jobRunId,
        workspaceId: bullJob.data.workspaceId,
      });
    }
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
      if (claim.status === "CANCELLATION_REQUESTED") {
        return await resolveJobFinish(repository, {
          ...leaseContext,
          requestedStatus: "CANCELLED",
        });
      }
      while (cursor < existing.totalItems) {
        const current = await repository.find(existing.id, existing.workspaceId);
        if (!current) throw new Error(`Job run disappeared: ${existing.id}`);
        if (current.status === "CANCELLATION_REQUESTED") {
          const finalStatus = await resolveJobFinish(repository, {
            ...leaseContext,
            requestedStatus: "CANCELLED",
          });
          logger.info({ jobRunId: existing.id, cursor }, "Job cancelled at a safe checkpoint");
          return finalStatus;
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
        if (!checkpointed) {
          return await resolveRejectedJobWrite(repository, leaseContext);
        }
        await bullJob.updateProgress(Math.round((cursor / existing.totalItems) * 100));
      }
      const finalStatus = await resolveJobFinish(repository, {
        ...leaseContext,
        requestedStatus: "COMPLETED",
      });
      logger.info({ jobRunId: existing.id, finalStatus }, "Job reached a terminal status");
      return finalStatus;
    } catch (error) {
      if (error instanceof RetryableJobClaimError) throw error;
      try {
        await resolveJobFinish(repository, {
          ...leaseContext,
          requestedStatus: "FAILED",
          errorMessage: error instanceof Error ? error.message : String(error),
        });
      } catch (finishError) {
        if (finishError instanceof RetryableJobClaimError) throw finishError;
      }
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
    if (!claim) {
      return resolveUnclaimedJob(repository, {
        jobRunId: bullJob.data.jobRunId,
        workspaceId: bullJob.data.workspaceId,
      });
    }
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
      if (claim.status === "CANCELLATION_REQUESTED") {
        return await resolveCatalogFinish(catalogRepository, repository, {
          ...leaseContext,
          batchId: batch.id,
          requestedStatus: "CANCELLED",
        });
      }
      while (cursor < parsed.entries.length) {
        const current = await repository.find(existing.id, existing.workspaceId);
        if (!current) throw new Error(`Job run disappeared: ${existing.id}`);
        if (current.status === "CANCELLATION_REQUESTED") {
          return await resolveCatalogFinish(catalogRepository, repository, {
            ...leaseContext,
            batchId: batch.id,
            requestedStatus: "CANCELLED",
          });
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
        if (!checkpointed) {
          return await resolveRejectedCatalogWrite(catalogRepository, repository, {
            ...leaseContext,
            batchId: batch.id,
          });
        }
        await bullJob.updateProgress(Math.round((cursor / parsed.entries.length) * 100));
      }
      const finalStatus = await resolveCatalogFinish(catalogRepository, repository, {
        ...leaseContext,
        batchId: batch.id,
        requestedStatus: "COMPLETED",
      });
      logger.info(
        { importBatchId: batch.id, jobRunId: existing.id, finalStatus },
        "Catalog import reached a terminal status",
      );
      return finalStatus;
    } catch (error) {
      if (error instanceof RetryableJobClaimError) throw error;
      try {
        await resolveCatalogFinish(catalogRepository, repository, {
          ...leaseContext,
          batchId: batch.id,
          requestedStatus: "FAILED",
          errorMessage: error instanceof Error ? error.message : String(error),
        });
      } catch (finishError) {
        if (finishError instanceof RetryableJobClaimError) throw finishError;
      }
      throw error;
    }
  },
  { connection: catalogConnection, concurrency: 1 },
);

let reaperRunning = false;
const runLeaseReaper = async () => {
  if (reaperRunning) return;
  reaperRunning = true;
  try {
    const requeued = await requeueExpiredJobs({
      repository,
      demoQueue: demoRecoveryQueue.queue,
      catalogQueue: catalogRecoveryQueue.queue,
    });
    if (requeued.length > 0) {
      logger.warn({ jobRunIds: requeued }, "Requeued jobs with expired database leases");
    }
  } finally {
    reaperRunning = false;
  }
};
const reaper = setInterval(() => {
  void runLeaseReaper().catch((error: unknown) =>
    logger.error({ error }, "Failed to requeue expired database leases"),
  );
}, JOB_REAPER_INTERVAL_MS);
reaper.unref();

const heartbeat = setInterval(() => {
  void repository
    .upsertWorkerHeartbeat(workerId, DEMO_JOB_QUEUE, workerMetadata)
    .catch((error: unknown) => logger.error({ error }, "Failed to persist worker heartbeat"));
}, 10_000);
heartbeat.unref();
await Promise.all([
  repository.upsertWorkerHeartbeat(workerId, DEMO_JOB_QUEUE, workerMetadata),
  runLeaseReaper(),
]);

worker.on("completed", (job) => logger.info({ bullJobId: job.id }, "BullMQ job completed"));
worker.on("failed", (job, error) =>
  logger.error({ bullJobId: job?.id, error }, "BullMQ job failed"),
);
worker.on("error", (error) => logger.error({ error }, "Worker error"));
catalogWorker.on("error", (error) => logger.error({ error }, "Catalog worker error"));

const close = async (signal: string) => {
  logger.info({ signal }, "Shutting down worker");
  clearInterval(heartbeat);
  clearInterval(reaper);
  await worker.close();
  await catalogWorker.close();
  await demoRecoveryQueue.queue.close();
  await catalogRecoveryQueue.queue.close();
  await connection.quit();
  await catalogConnection.quit();
  await demoRecoveryQueue.connection.quit();
  await catalogRecoveryQueue.connection.quit();
  await sql.end();
  process.exit(0);
};

process.on("SIGINT", () => void close("SIGINT"));
process.on("SIGTERM", () => void close("SIGTERM"));
logger.info(
  { workerId, queue: DEMO_JOB_QUEUE, buildCommit: config.BUILD_COMMIT },
  "Worker started",
);
