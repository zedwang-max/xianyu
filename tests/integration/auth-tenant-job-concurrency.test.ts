import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../apps/api/src/app.js";
import { loadConfig } from "../../packages/config/src/index.js";
import { JobRunRepository, createDatabase } from "../../packages/db/src/index.js";

const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for auth and JobRun integration tests");
if (!redisUrl) throw new Error("REDIS_URL is required for auth and JobRun integration tests");

const database = createDatabase(databaseUrl, 8);
const repository = new JobRunRepository(database.db);
const workspaceA = `test-auth-a-${randomUUID()}`;
const workspaceB = `test-auth-b-${randomUUID()}`;
const userA = `test-user-a-${randomUUID()}`;
const userB = `test-user-b-${randomUUID()}`;
const tokenA = `synthetic-session-${randomUUID()}`;
const tokenHashA = createHash("sha256").update(tokenA, "utf8").digest("hex");
const jobIds: string[] = [];
const app = buildApp(
  loadConfig({
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    BUILD_COMMIT: `auth-concurrency-${randomUUID()}`,
    LOG_LEVEL: "error",
  }),
);

async function createJob(workspaceId: string) {
  const id = randomUUID();
  jobIds.push(id);
  return repository.create({
    id,
    workspaceId,
    type: "auth-concurrency-test",
    totalItems: 2,
  });
}

describe("authenticated tenant and JobRun concurrency integration", () => {
  beforeAll(async () => {
    await database.sql`
      insert into users (id, display_name)
      values (${userA}, 'Synthetic A'), (${userB}, 'Synthetic B')
    `;
    await database.sql`
      insert into workspaces (id, name, owner_user_id)
      values
        (${workspaceA}, 'Synthetic workspace A', ${userA}),
        (${workspaceB}, 'Synthetic workspace B', ${userB})
    `;
    await database.sql`
      insert into workspace_memberships (workspace_id, user_id, role)
      values
        (${workspaceA}, ${userA}, 'OWNER'),
        (${workspaceB}, ${userB}, 'OWNER')
    `;
    await database.sql`
      insert into auth_sessions (user_id, token_hash, expires_at)
      values (${userA}, ${tokenHashA}, now() + interval '1 hour')
    `;
  });

  afterAll(async () => {
    await app.close();
    await database.sql`delete from audit_events where workspace_id in (${workspaceA}, ${workspaceB})`;
    await database.sql`delete from job_runs where workspace_id in (${workspaceA}, ${workspaceB})`;
    await database.sql`delete from auth_sessions where user_id in (${userA}, ${userB})`;
    await database.sql`
      delete from workspace_memberships
      where workspace_id in (${workspaceA}, ${workspaceB})
    `;
    await database.sql`delete from workspaces where id in (${workspaceA}, ${workspaceB})`;
    await database.sql`delete from users where id in (${userA}, ${userB})`;
    await database.sql.end();
  });

  it("rejects missing authentication and a forged workspace membership", async () => {
    const job = await createJob(workspaceB);
    const missing = await app.inject({
      method: "GET",
      url: `/api/jobs/${job.id}`,
      headers: { "x-workspace-id": workspaceB },
    });
    expect(missing.statusCode).toBe(401);

    const forbidden = await app.inject({
      method: "GET",
      url: `/api/jobs/${job.id}`,
      headers: {
        authorization: `Bearer ${tokenA}`,
        "x-workspace-id": workspaceB,
      },
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it("does not reveal a resource from another workspace through an authorized selector", async () => {
    const job = await createJob(workspaceB);
    const response = await app.inject({
      method: "GET",
      url: `/api/jobs/${job.id}`,
      headers: {
        authorization: `Bearer ${tokenA}`,
        "x-workspace-id": workspaceA,
      },
    });
    expect(response.statusCode).toBe(404);
  });

  it("allows exactly one atomic claim from two workers", async () => {
    const job = await createJob(workspaceA);
    const [first, second] = await Promise.all([
      repository.acquireLease({
        jobRunId: job.id,
        workspaceId: workspaceA,
        workerId: "worker-a",
        leaseMs: 30_000,
        correlationId: randomUUID(),
      }),
      repository.acquireLease({
        jobRunId: job.id,
        workspaceId: workspaceA,
        workerId: "worker-b",
        leaseMs: 30_000,
        correlationId: randomUUID(),
      }),
    ]);
    expect([first, second].filter(Boolean)).toHaveLength(1);
    expect((first ?? second)?.fencingToken).toBe(1);
  });

  it("increments fencing on takeover and rejects the old token", async () => {
    const job = await createJob(workspaceA);
    const first = await repository.acquireLease({
      jobRunId: job.id,
      workspaceId: workspaceA,
      workerId: "worker-old",
      leaseMs: 30_000,
      correlationId: randomUUID(),
    });
    expect(first).toBeDefined();
    await database.sql`
      update job_runs
      set lease_expires_at = now() - interval '1 second'
      where id = ${job.id}
    `;
    const second = await repository.acquireLease({
      jobRunId: job.id,
      workspaceId: workspaceA,
      workerId: "worker-new",
      leaseMs: 30_000,
      correlationId: randomUUID(),
    });
    expect(second?.fencingToken).toBe(2);

    const staleCheckpoint = await repository.checkpoint({
      jobRunId: job.id,
      workspaceId: workspaceA,
      workerId: "worker-old",
      fencingToken: first!.fencingToken,
      actorId: "worker-old",
      correlationId: randomUUID(),
      sequence: 1,
      step: "STALE",
      cursor: 1,
      data: {},
      leaseMs: 30_000,
    });
    expect(staleCheckpoint).toBe(false);
    const staleRenewal = await repository.renewLease({
      jobRunId: job.id,
      workspaceId: workspaceA,
      workerId: "worker-old",
      fencingToken: first!.fencingToken,
      actorId: "worker-old",
      correlationId: randomUUID(),
      leaseMs: 30_000,
    });
    expect(staleRenewal).toBeUndefined();
    const staleFinish = await repository.finish({
      jobRunId: job.id,
      workspaceId: workspaceA,
      workerId: "worker-old",
      fencingToken: first!.fencingToken,
      actorId: "worker-old",
      correlationId: randomUUID(),
      status: "COMPLETED",
    });
    expect(staleFinish).toBeUndefined();

    const completed = await repository.finish({
      jobRunId: job.id,
      workspaceId: workspaceA,
      workerId: "worker-new",
      fencingToken: second!.fencingToken,
      actorId: "worker-new",
      correlationId: randomUUID(),
      status: "COMPLETED",
    });
    expect(completed?.status).toBe("COMPLETED");
    const deniedAudits = await database.sql`
      select count(*)::int as count
      from audit_events
      where workspace_id = ${workspaceA}
        and entity_id = ${job.id}
        and result = 'DENIED'
    `;
    expect(deniedAudits[0]?.count).toBeGreaterThanOrEqual(3);
  });

  it("keeps terminal state monotonic under cancel and finish competition", async () => {
    const job = await createJob(workspaceA);
    const claim = await repository.acquireLease({
      jobRunId: job.id,
      workspaceId: workspaceA,
      workerId: "worker-race",
      leaseMs: 30_000,
      correlationId: randomUUID(),
    });
    expect(claim).toBeDefined();
    const lease = {
      jobRunId: job.id,
      workspaceId: workspaceA,
      workerId: "worker-race",
      fencingToken: claim!.fencingToken,
      actorId: "worker-race",
      correlationId: randomUUID(),
    };

    const [cancellation, completion] = await Promise.all([
      repository.requestCancellation(job.id, {
        workspaceId: workspaceA,
        actorId: userA,
        correlationId: randomUUID(),
      }),
      repository.finish({ ...lease, status: "COMPLETED" }),
    ]);

    let current = await repository.find(job.id, workspaceA);
    if (current?.status === "CANCELLATION_REQUESTED") {
      const cancelled = await repository.finish({ ...lease, status: "CANCELLED" });
      expect(cancelled?.status).toBe("CANCELLED");
      current = await repository.find(job.id, workspaceA);
    }
    expect(["COMPLETED", "CANCELLED"]).toContain(current?.status);
    expect(cancellation.kind === "accepted" || completion !== undefined).toBe(true);

    const repeated = await repository.requestCancellation(job.id, {
      workspaceId: workspaceA,
      actorId: userA,
      correlationId: randomUUID(),
    });
    expect(repeated.kind).toBe("conflict");
    expect((await repository.find(job.id, workspaceA))?.status).toBe(current?.status);
  });
});
