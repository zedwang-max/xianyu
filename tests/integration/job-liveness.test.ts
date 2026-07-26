import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  RetryableJobClaimError,
  createRecoveryJobId,
  requeueExpiredJobs,
  resolveJobFinish,
  resolveUnclaimedJob,
} from "../../apps/worker/src/job-liveness.js";
import {
  CatalogRepository,
  JobRunRepository,
  createDatabase,
} from "../../packages/db/src/index.js";
import {
  JOB_LEASE_MS,
  JOB_RETRY_BACKOFF_MS,
  createCatalogImportQueue,
  createDemoJobQueue,
  createJobOptions,
} from "../../packages/queue/src/index.js";

const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for job liveness integration tests");
if (!redisUrl) throw new Error("REDIS_URL is required for job liveness integration tests");

const database = createDatabase(databaseUrl, 4);
const repository = new JobRunRepository(database.db);
const catalogRepository = new CatalogRepository(database.db);
const demoQueueResources = createDemoJobQueue(redisUrl);
const catalogQueueResources = createCatalogImportQueue(redisUrl);
const workspaceId = `test-liveness-${randomUUID()}`;
const userId = `test-liveness-user-${randomUUID()}`;
const recoveryQueueJobIds: Array<{ queue: "demo" | "catalog"; id: string }> = [];

async function createJob(type = "demo-resumable-job") {
  return repository.create({
    id: randomUUID(),
    workspaceId,
    type,
    totalItems: 2,
  });
}

describe("JobRun liveness fault injection", () => {
  beforeAll(async () => {
    await database.sql`
      insert into users (id, display_name)
      values (${userId}, 'Synthetic liveness owner')
    `;
    await database.sql`
      insert into workspaces (id, name, owner_user_id)
      values (${workspaceId}, 'Synthetic liveness workspace', ${userId})
    `;
    await database.sql`
      insert into workspace_memberships (workspace_id, user_id, role)
      values (${workspaceId}, ${userId}, 'OWNER')
    `;
  });

  afterAll(async () => {
    for (const queued of recoveryQueueJobIds) {
      const queue =
        queued.queue === "demo" ? demoQueueResources.queue : catalogQueueResources.queue;
      await (await queue.getJob(queued.id))?.remove();
    }
    await demoQueueResources.queue.close();
    await catalogQueueResources.queue.close();
    await demoQueueResources.connection.quit();
    await catalogQueueResources.connection.quit();
    await database.sql`delete from audit_events where workspace_id = ${workspaceId}`;
    await database.sql`delete from import_batches where workspace_id = ${workspaceId}`;
    await database.sql`delete from job_runs where workspace_id = ${workspaceId}`;
    await database.sql`delete from workspace_memberships where workspace_id = ${workspaceId}`;
    await database.sql`delete from workspaces where id = ${workspaceId}`;
    await database.sql`delete from users where id = ${userId}`;
    await database.sql.end();
  });

  it("makes a live-lease claim miss retryable and a terminal redelivery idempotent", async () => {
    const job = await createJob();
    const claim = await repository.acquireLease({
      jobRunId: job.id,
      workspaceId,
      workerId: "live-worker",
      leaseMs: JOB_LEASE_MS,
      correlationId: randomUUID(),
    });
    expect(claim).toBeDefined();

    await expect(
      resolveUnclaimedJob(repository, {
        jobRunId: job.id,
        workspaceId,
      }),
    ).rejects.toBeInstanceOf(RetryableJobClaimError);

    await repository.finish({
      jobRunId: job.id,
      workspaceId,
      workerId: "live-worker",
      fencingToken: claim!.fencingToken,
      actorId: "live-worker",
      correlationId: randomUUID(),
      status: "COMPLETED",
    });
    await expect(
      resolveUnclaimedJob(repository, {
        jobRunId: job.id,
        workspaceId,
      }),
    ).resolves.toBe("COMPLETED");
  });

  it("claims an expired cancellation request and finishes it directly as cancelled", async () => {
    const job = await createJob();
    const first = await repository.acquireLease({
      jobRunId: job.id,
      workspaceId,
      workerId: "killed-worker",
      leaseMs: JOB_LEASE_MS,
      correlationId: randomUUID(),
    });
    expect(first).toBeDefined();
    await repository.requestCancellation(job.id, {
      workspaceId,
      actorId: userId,
      correlationId: randomUUID(),
    });
    await database.sql`
      update job_runs
      set lease_expires_at = now() - interval '1 second'
      where id = ${job.id} and workspace_id = ${workspaceId}
    `;

    const takeover = await repository.acquireLease({
      jobRunId: job.id,
      workspaceId,
      workerId: "recovery-worker",
      leaseMs: JOB_LEASE_MS,
      correlationId: randomUUID(),
    });
    expect(takeover?.status).toBe("CANCELLATION_REQUESTED");
    expect(takeover?.fencingToken).toBe(2);

    const finalStatus = await resolveJobFinish(repository, {
      jobRunId: job.id,
      workspaceId,
      workerId: "recovery-worker",
      fencingToken: takeover!.fencingToken,
      actorId: "recovery-worker",
      correlationId: randomUUID(),
      requestedStatus: "CANCELLED",
    });
    expect(finalStatus).toBe("CANCELLED");
    expect((await repository.find(job.id, workspaceId))?.status).toBe("CANCELLED");
  });

  it("reroutes a completion rejected by a cancellation race to cancelled", async () => {
    const job = await createJob();
    const claim = await repository.acquireLease({
      jobRunId: job.id,
      workspaceId,
      workerId: "racing-worker",
      leaseMs: JOB_LEASE_MS,
      correlationId: randomUUID(),
    });
    await repository.requestCancellation(job.id, {
      workspaceId,
      actorId: userId,
      correlationId: randomUUID(),
    });

    const finalStatus = await resolveJobFinish(repository, {
      jobRunId: job.id,
      workspaceId,
      workerId: "racing-worker",
      fencingToken: claim!.fencingToken,
      actorId: "racing-worker",
      correlationId: randomUUID(),
      requestedStatus: "COMPLETED",
    });
    expect(finalStatus).toBe("CANCELLED");
  });

  it("requeues an expired running job after its worker process is killed", async () => {
    const job = await createJob();
    const killedWorker = spawn(
      process.execPath,
      [
        "-e",
        "process.stdout.write('ready\\n'); setInterval(() => undefined, 1000).unref(); setTimeout(() => undefined, 60000);",
      ],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    await once(killedWorker.stdout!, "data");
    const killedWorkerId = `fault-child-${killedWorker.pid}`;
    const killedClaim = await repository.acquireLease({
      jobRunId: job.id,
      workspaceId,
      workerId: killedWorkerId,
      leaseMs: JOB_LEASE_MS,
      correlationId: randomUUID(),
    });
    expect(killedClaim?.leaseOwner).toBe(killedWorkerId);
    expect(killedWorker.kill("SIGKILL")).toBe(true);
    await once(killedWorker, "exit");
    await database.sql`
        update job_runs
        set lease_expires_at = now() - interval '1 second'
        where id = ${job.id} and workspace_id = ${workspaceId}
      `;

    const requeued = await requeueExpiredJobs({
      repository,
      demoQueue: demoQueueResources.queue,
      catalogQueue: catalogQueueResources.queue,
    });
    expect(requeued).toContain(job.id);

    const recoveryJobId = createRecoveryJobId(job.id, killedClaim!.fencingToken);
    recoveryQueueJobIds.push({ queue: "demo", id: recoveryJobId });
    const recoveryJob = await demoQueueResources.queue.getJob(recoveryJobId);
    expect(recoveryJob?.data).toEqual({ jobRunId: job.id, workspaceId });
    expect(recoveryJob?.opts.attempts).toBe(createJobOptions(job.id).attempts);
    expect(JOB_RETRY_BACKOFF_MS).toBeGreaterThan(JOB_LEASE_MS);

    const takeover = await repository.acquireLease({
      jobRunId: job.id,
      workspaceId,
      workerId: "replacement-worker",
      leaseMs: JOB_LEASE_MS,
      correlationId: randomUUID(),
    });
    expect(takeover?.fencingToken).toBe(2);
    expect(
      await repository.finish({
        jobRunId: job.id,
        workspaceId,
        workerId: "replacement-worker",
        fencingToken: takeover!.fencingToken,
        actorId: "replacement-worker",
        correlationId: randomUUID(),
        status: "COMPLETED",
      }),
    ).toBeDefined();
  });

  it("routes an expired catalog import to the catalog recovery queue", async () => {
    const created = await catalogRepository.createImport({
      id: randomUUID(),
      jobRunId: randomUUID(),
      workspaceId,
      filename: "fault-injection.csv",
      fileHash: randomUUID().replaceAll("-", ""),
      sourceContent: "product_sku,title,variant_sku,variant_name,price,stock",
      totalRows: 0,
    });
    const claim = await repository.acquireLease({
      jobRunId: created.batch.jobRunId,
      workspaceId,
      workerId: "dead-catalog-worker",
      leaseMs: JOB_LEASE_MS,
      correlationId: randomUUID(),
    });
    await database.sql`
      update job_runs
      set lease_expires_at = now() - interval '1 second'
      where id = ${created.batch.jobRunId} and workspace_id = ${workspaceId}
    `;

    const requeued = await requeueExpiredJobs({
      repository,
      demoQueue: demoQueueResources.queue,
      catalogQueue: catalogQueueResources.queue,
    });
    expect(requeued).toContain(created.batch.jobRunId);
    const recoveryJobId = createRecoveryJobId(created.batch.jobRunId, claim!.fencingToken);
    recoveryQueueJobIds.push({ queue: "catalog", id: recoveryJobId });
    expect(await catalogQueueResources.queue.getJob(recoveryJobId)).toBeDefined();
  });

  it("synchronizes a pending catalog batch when its job is cancelled", async () => {
    const created = await catalogRepository.createImport({
      id: randomUUID(),
      jobRunId: randomUUID(),
      workspaceId,
      filename: "pending-cancel.csv",
      fileHash: randomUUID().replaceAll("-", ""),
      sourceContent: "product_sku,title,variant_sku,variant_name,price,stock",
      totalRows: 0,
    });
    const cancellation = await repository.requestCancellation(created.batch.jobRunId, {
      workspaceId,
      actorId: userId,
      correlationId: randomUUID(),
    });

    expect(cancellation.kind).toBe("accepted");
    expect(cancellation.kind === "accepted" ? cancellation.job.status : undefined).toBe(
      "CANCELLED",
    );
    expect((await catalogRepository.findImport(created.batch.id, workspaceId))?.batch.status).toBe(
      "CANCELLED",
    );
  });
});
