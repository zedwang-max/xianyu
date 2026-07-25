import { Queue } from "bullmq";
import { Redis } from "ioredis";

export const DEMO_JOB_QUEUE = "demo-job-runs";
export const CATALOG_IMPORT_QUEUE = "catalog-import-runs";

export function createRedisConnection(redisUrl: string) {
  return new Redis(redisUrl, { maxRetriesPerRequest: null, enableReadyCheck: true });
}

export function createDemoJobQueue(redisUrl: string) {
  const connection = createRedisConnection(redisUrl);
  const queue = new Queue(DEMO_JOB_QUEUE, { connection });
  return { connection, queue };
}

export function createCatalogImportQueue(redisUrl: string) {
  const connection = createRedisConnection(redisUrl);
  const queue = new Queue(CATALOG_IMPORT_QUEUE, { connection });
  return { connection, queue };
}
