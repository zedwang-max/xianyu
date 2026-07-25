import { and, desc, eq } from "drizzle-orm";
import type { JobStatus } from "@xianyu/domain";
import type { Database } from "./client.js";
import { jobCheckpoints, jobRuns, workerHeartbeats } from "./schema/index.js";

export class JobRunRepository {
  constructor(private readonly db: Database) {}

  async create(input: { id: string; workspaceId: string; type: string; totalItems: number }) {
    const [job] = await this.db.insert(jobRuns).values(input).returning();
    return job!;
  }

  async find(jobRunId: string) {
    const [job] = await this.db.select().from(jobRuns).where(eq(jobRuns.id, jobRunId)).limit(1);
    if (!job) return undefined;
    const [checkpoint] = await this.db
      .select()
      .from(jobCheckpoints)
      .where(eq(jobCheckpoints.jobRunId, jobRunId))
      .orderBy(desc(jobCheckpoints.sequence))
      .limit(1);
    return { ...job, lastCheckpoint: checkpoint };
  }

  async requestCancellation(jobRunId: string) {
    const [job] = await this.db
      .update(jobRuns)
      .set({
        status: "CANCELLATION_REQUESTED",
        cancellationRequestedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(jobRuns.id, jobRunId))
      .returning();
    return job;
  }

  async acquireLease(jobRunId: string, workerId: string, leaseMs: number) {
    const now = new Date();
    const [job] = await this.db
      .update(jobRuns)
      .set({
        status: "RUNNING",
        leaseOwner: workerId,
        leaseExpiresAt: new Date(now.getTime() + leaseMs),
        heartbeatAt: now,
        updatedAt: now,
      })
      .where(eq(jobRuns.id, jobRunId))
      .returning();
    return job;
  }

  async checkpoint(input: {
    jobRunId: string;
    workerId: string;
    sequence: number;
    step: string;
    cursor: number;
    data: Record<string, unknown>;
    leaseMs: number;
  }) {
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx
        .insert(jobCheckpoints)
        .values({
          jobRunId: input.jobRunId,
          sequence: input.sequence,
          step: input.step,
          cursor: input.cursor,
          data: input.data,
        })
        .onConflictDoNothing();
      await tx
        .update(jobRuns)
        .set({
          processedItems: input.cursor,
          currentStep: input.step,
          leaseOwner: input.workerId,
          leaseExpiresAt: new Date(now.getTime() + input.leaseMs),
          heartbeatAt: now,
          updatedAt: now,
        })
        .where(and(eq(jobRuns.id, input.jobRunId), eq(jobRuns.leaseOwner, input.workerId)));
    });
  }

  async finish(
    jobRunId: string,
    status: Extract<JobStatus, "COMPLETED" | "CANCELLED" | "FAILED">,
    errorMessage?: string,
  ) {
    await this.db
      .update(jobRuns)
      .set({
        status,
        errorMessage: errorMessage ?? null,
        leaseOwner: null,
        leaseExpiresAt: null,
        heartbeatAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(jobRuns.id, jobRunId));
  }

  async upsertWorkerHeartbeat(
    workerId: string,
    queueName: string,
    metadata: Record<string, unknown>,
  ) {
    await this.db
      .insert(workerHeartbeats)
      .values({ workerId, queueName, metadata, heartbeatAt: new Date(), healthy: true })
      .onConflictDoUpdate({
        target: workerHeartbeats.workerId,
        set: { queueName, metadata, heartbeatAt: new Date(), healthy: true },
      });
  }

  async latestWorkerHeartbeat(queueName: string) {
    const [heartbeat] = await this.db
      .select()
      .from(workerHeartbeats)
      .where(eq(workerHeartbeats.queueName, queueName))
      .orderBy(desc(workerHeartbeats.heartbeatAt))
      .limit(1);
    return heartbeat;
  }
}
