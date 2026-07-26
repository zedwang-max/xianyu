import { Queue, type JobsOptions } from "bullmq";
import { Redis } from "ioredis";

export const DEMO_JOB_QUEUE = "demo-job-runs";
export const CATALOG_IMPORT_QUEUE = "catalog-import-runs";
export const JOB_LEASE_MS = 30_000;
export const JOB_RETRY_BACKOFF_MS = JOB_LEASE_MS + 1_000;
export const JOB_REAPER_INTERVAL_MS = Math.floor(JOB_LEASE_MS / 2);
export const JOB_MAX_ATTEMPTS = 5;

export interface WorkspaceJobData {
  jobRunId: string;
  workspaceId: string;
}

export function createJobOptions(jobId: string): JobsOptions {
  return {
    jobId,
    attempts: JOB_MAX_ATTEMPTS,
    backoff: { type: "exponential", delay: JOB_RETRY_BACKOFF_MS },
    removeOnComplete: 100,
    removeOnFail: 100,
  };
}

export function createRedisConnection(redisUrl: string) {
  return new Redis(redisUrl, { maxRetriesPerRequest: null, enableReadyCheck: true });
}

export function createDemoJobQueue(redisUrl: string) {
  const connection = createRedisConnection(redisUrl);
  const queue = new Queue<WorkspaceJobData>(DEMO_JOB_QUEUE, { connection });
  return { connection, queue };
}

export function createCatalogImportQueue(redisUrl: string) {
  const connection = createRedisConnection(redisUrl);
  const queue = new Queue<WorkspaceJobData>(CATALOG_IMPORT_QUEUE, { connection });
  return { connection, queue };
}
