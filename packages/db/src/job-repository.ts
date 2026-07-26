import { and, desc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { JobStatus } from "@xianyu/domain";
import type { Database } from "./client.js";
import {
  auditEvents,
  importBatches,
  jobCheckpoints,
  jobRuns,
  workerHeartbeats,
} from "./schema/index.js";

interface TransitionContext {
  workspaceId: string;
  actorId: string;
  correlationId: string;
}

interface LeaseContext extends TransitionContext {
  jobRunId: string;
  workerId: string;
  fencingToken: number;
}

export class JobRunRepository {
  constructor(private readonly db: Database) {}

  async create(input: { id: string; workspaceId: string; type: string; totalItems: number }) {
    const [job] = await this.db.insert(jobRuns).values(input).returning();
    return job!;
  }

  async find(jobRunId: string, workspaceId: string) {
    const [job] = await this.db
      .select()
      .from(jobRuns)
      .where(and(eq(jobRuns.id, jobRunId), eq(jobRuns.workspaceId, workspaceId)))
      .limit(1);
    if (!job) return undefined;
    const [checkpoint] = await this.db
      .select()
      .from(jobCheckpoints)
      .where(
        and(eq(jobCheckpoints.jobRunId, jobRunId), eq(jobCheckpoints.workspaceId, workspaceId)),
      )
      .orderBy(desc(jobCheckpoints.sequence))
      .limit(1);
    return { ...job, lastCheckpoint: checkpoint };
  }

  async requestCancellation(
    jobRunId: string,
    context: TransitionContext,
  ): Promise<
    | { kind: "accepted"; job: typeof jobRuns.$inferSelect }
    | { kind: "conflict"; job: typeof jobRuns.$inferSelect }
    | { kind: "not_found" }
  > {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      const [updated] = await tx
        .update(jobRuns)
        .set({
          status: sql<JobStatus>`case
            when ${jobRuns.status} = 'PENDING'::job_status then 'CANCELLED'::job_status
            else 'CANCELLATION_REQUESTED'::job_status
          end`,
          cancellationRequestedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(jobRuns.id, jobRunId),
            eq(jobRuns.workspaceId, context.workspaceId),
            inArray(jobRuns.status, ["PENDING", "RUNNING", "CANCELLATION_REQUESTED"]),
          ),
        )
        .returning();
      if (updated) {
        if (updated.status === "CANCELLED") {
          await tx
            .update(importBatches)
            .set({ status: "CANCELLED", updatedAt: now })
            .where(
              and(
                eq(importBatches.jobRunId, jobRunId),
                eq(importBatches.workspaceId, context.workspaceId),
              ),
            );
        }
        await tx.insert(auditEvents).values({
          workspaceId: context.workspaceId,
          actorId: context.actorId,
          correlationId: context.correlationId,
          action: "job.cancel.request",
          entityType: "JobRun",
          entityId: jobRunId,
          result: "SUCCESS",
          metadata: { status: updated.status },
        });
        return { kind: "accepted", job: updated };
      }

      const [existing] = await tx
        .select()
        .from(jobRuns)
        .where(and(eq(jobRuns.id, jobRunId), eq(jobRuns.workspaceId, context.workspaceId)))
        .limit(1);
      if (!existing) return { kind: "not_found" };
      await tx.insert(auditEvents).values({
        workspaceId: context.workspaceId,
        actorId: context.actorId,
        correlationId: context.correlationId,
        action: "job.cancel.request",
        entityType: "JobRun",
        entityId: jobRunId,
        result: "DENIED",
        metadata: { reason: "terminal_status", status: existing.status },
      });
      return { kind: "conflict", job: existing };
    });
  }

  async acquireLease(input: {
    jobRunId: string;
    workspaceId: string;
    workerId: string;
    leaseMs: number;
    correlationId: string;
  }) {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      const [job] = await tx
        .update(jobRuns)
        .set({
          status: sql<JobStatus>`case
            when ${jobRuns.status} = 'CANCELLATION_REQUESTED'::job_status
              then 'CANCELLATION_REQUESTED'::job_status
            else 'RUNNING'::job_status
          end`,
          leaseOwner: input.workerId,
          leaseExpiresAt: new Date(now.getTime() + input.leaseMs),
          heartbeatAt: now,
          fencingToken: sql`${jobRuns.fencingToken} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(jobRuns.id, input.jobRunId),
            eq(jobRuns.workspaceId, input.workspaceId),
            or(
              eq(jobRuns.status, "PENDING"),
              and(
                inArray(jobRuns.status, ["RUNNING", "CANCELLATION_REQUESTED"]),
                or(isNull(jobRuns.leaseExpiresAt), lte(jobRuns.leaseExpiresAt, now)),
              ),
            ),
          ),
        )
        .returning();
      await tx.insert(auditEvents).values({
        workspaceId: input.workspaceId,
        actorId: input.workerId,
        correlationId: input.correlationId,
        action: "job.lease.claim",
        entityType: "JobRun",
        entityId: input.jobRunId,
        result: job ? "SUCCESS" : "DENIED",
        metadata: job
          ? { fencingToken: job.fencingToken }
          : { reason: "not_claimable_or_live_lease" },
      });
      return job;
    });
  }

  async renewLease(input: LeaseContext & { leaseMs: number }) {
    const now = new Date();
    const [job] = await this.db
      .update(jobRuns)
      .set({
        leaseExpiresAt: new Date(now.getTime() + input.leaseMs),
        heartbeatAt: now,
        updatedAt: now,
      })
      .where(this.liveLeasePredicate(input, now))
      .returning();
    if (!job) await this.recordLeaseRejection(input, "job.lease.renew");
    return job;
  }

  async checkpoint(
    input: LeaseContext & {
      sequence: number;
      step: string;
      cursor: number;
      data: Record<string, unknown>;
      leaseMs: number;
    },
  ) {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      const [job] = await tx
        .update(jobRuns)
        .set({
          processedItems: input.cursor,
          currentStep: input.step,
          leaseExpiresAt: new Date(now.getTime() + input.leaseMs),
          heartbeatAt: now,
          updatedAt: now,
        })
        .where(this.liveLeasePredicate(input, now))
        .returning({ id: jobRuns.id });
      if (!job) {
        await tx.insert(auditEvents).values({
          workspaceId: input.workspaceId,
          actorId: input.actorId,
          correlationId: input.correlationId,
          action: "job.checkpoint.write",
          entityType: "JobRun",
          entityId: input.jobRunId,
          result: "DENIED",
          metadata: {
            reason: "stale_owner_token_or_lease",
            fencingToken: input.fencingToken,
          },
        });
        return false;
      }
      await tx
        .insert(jobCheckpoints)
        .values({
          jobRunId: input.jobRunId,
          workspaceId: input.workspaceId,
          sequence: input.sequence,
          step: input.step,
          cursor: input.cursor,
          data: input.data,
        })
        .onConflictDoNothing();
      return true;
    });
  }

  async finish(
    input: LeaseContext & {
      status: Extract<JobStatus, "COMPLETED" | "CANCELLED" | "FAILED">;
      errorMessage?: string;
    },
  ) {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      const sourceStatus = input.status === "CANCELLED" ? "CANCELLATION_REQUESTED" : "RUNNING";
      const [job] = await tx
        .update(jobRuns)
        .set({
          status: input.status,
          errorMessage: input.errorMessage ?? null,
          leaseOwner: null,
          leaseExpiresAt: null,
          heartbeatAt: now,
          updatedAt: now,
        })
        .where(and(this.liveLeaseIdentityPredicate(input, now), eq(jobRuns.status, sourceStatus)))
        .returning();
      await tx.insert(auditEvents).values({
        workspaceId: input.workspaceId,
        actorId: input.actorId,
        correlationId: input.correlationId,
        action: `job.finish.${input.status.toLowerCase()}`,
        entityType: "JobRun",
        entityId: input.jobRunId,
        result: job ? "SUCCESS" : "DENIED",
        metadata: job
          ? { fencingToken: input.fencingToken, status: input.status }
          : {
              reason: "invalid_source_stale_owner_token_or_lease",
              fencingToken: input.fencingToken,
            },
      });
      return job;
    });
  }

  async listExpiredLeaseJobs(now = new Date(), limit = 100) {
    const boundedLimit = Math.max(1, Math.min(limit, 500));
    return this.db
      .select({
        id: jobRuns.id,
        workspaceId: jobRuns.workspaceId,
        type: jobRuns.type,
        status: jobRuns.status,
        fencingToken: jobRuns.fencingToken,
      })
      .from(jobRuns)
      .where(
        and(
          inArray(jobRuns.status, ["RUNNING", "CANCELLATION_REQUESTED"]),
          lte(jobRuns.leaseExpiresAt, now),
        ),
      )
      .orderBy(jobRuns.leaseExpiresAt)
      .limit(boundedLimit);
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

  private liveLeasePredicate(input: LeaseContext, now: Date) {
    return and(this.liveLeaseIdentityPredicate(input, now), eq(jobRuns.status, "RUNNING"));
  }

  private liveLeaseIdentityPredicate(input: LeaseContext, now: Date) {
    return and(
      eq(jobRuns.id, input.jobRunId),
      eq(jobRuns.workspaceId, input.workspaceId),
      eq(jobRuns.leaseOwner, input.workerId),
      eq(jobRuns.fencingToken, input.fencingToken),
      gt(jobRuns.leaseExpiresAt, now),
    );
  }

  private async recordLeaseRejection(input: LeaseContext, action: string) {
    await this.db.insert(auditEvents).values({
      workspaceId: input.workspaceId,
      actorId: input.actorId,
      correlationId: input.correlationId,
      action,
      entityType: "JobRun",
      entityId: input.jobRunId,
      result: "DENIED",
      metadata: {
        reason: "stale_owner_token_or_lease",
        fencingToken: input.fencingToken,
      },
    });
  }
}
