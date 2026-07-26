import { and, eq, gt } from "drizzle-orm";
import type { CatalogImportEntry } from "@xianyu/domain";
import type { Database } from "./client.js";
import {
  importBatches,
  auditEvents,
  jobCheckpoints,
  jobRuns,
  productVariants,
  products,
} from "./schema/index.js";

export class CatalogRepository {
  constructor(private readonly db: Database) {}

  async createImport(input: {
    id: string;
    jobRunId: string;
    workspaceId: string;
    filename: string;
    fileHash: string;
    sourceContent: string;
    totalRows: number;
  }) {
    return this.db.transaction(async (tx) => {
      await tx.insert(jobRuns).values({
        id: input.jobRunId,
        workspaceId: input.workspaceId,
        type: "catalog-csv-import",
        totalItems: input.totalRows,
      });
      const [created] = await tx
        .insert(importBatches)
        .values(input)
        .onConflictDoNothing({
          target: [importBatches.workspaceId, importBatches.fileHash],
        })
        .returning();
      if (created) return { batch: created, duplicate: false };

      await tx.delete(jobRuns).where(eq(jobRuns.id, input.jobRunId));
      const [existing] = await tx
        .select()
        .from(importBatches)
        .where(
          and(
            eq(importBatches.workspaceId, input.workspaceId),
            eq(importBatches.fileHash, input.fileHash),
          ),
        )
        .limit(1);
      if (!existing) throw new Error("Import idempotency conflict could not be resolved");
      return { batch: existing, duplicate: true };
    });
  }

  async findImport(batchId: string, workspaceId: string) {
    const [batch] = await this.db
      .select()
      .from(importBatches)
      .where(and(eq(importBatches.id, batchId), eq(importBatches.workspaceId, workspaceId)))
      .limit(1);
    if (!batch) return undefined;
    const [job] = await this.db
      .select()
      .from(jobRuns)
      .where(and(eq(jobRuns.id, batch.jobRunId), eq(jobRuns.workspaceId, workspaceId)))
      .limit(1);
    if (!job) return undefined;
    return { batch, job };
  }

  async findImportByJobRun(jobRunId: string, workspaceId: string) {
    const [batch] = await this.db
      .select()
      .from(importBatches)
      .where(and(eq(importBatches.jobRunId, jobRunId), eq(importBatches.workspaceId, workspaceId)))
      .limit(1);
    return batch;
  }

  async processChunk(input: {
    batchId: string;
    jobRunId: string;
    workspaceId: string;
    workerId: string;
    fencingToken: number;
    actorId: string;
    correlationId: string;
    leaseMs: number;
    sequence: number;
    cursor: number;
    entries: readonly CatalogImportEntry[];
    errorReportAppend: string;
  }) {
    const successCount = input.entries.filter((entry) => entry.valid).length;
    const failureCount = input.entries.length - successCount;
    const now = new Date();
    return this.db.transaction(async (tx) => {
      const [leasedJob] = await tx
        .select({ id: jobRuns.id })
        .from(jobRuns)
        .where(
          and(
            eq(jobRuns.id, input.jobRunId),
            eq(jobRuns.workspaceId, input.workspaceId),
            eq(jobRuns.status, "RUNNING"),
            eq(jobRuns.leaseOwner, input.workerId),
            eq(jobRuns.fencingToken, input.fencingToken),
            gt(jobRuns.leaseExpiresAt, now),
          ),
        )
        .for("update")
        .limit(1);
      if (!leasedJob) {
        await tx.insert(auditEvents).values({
          workspaceId: input.workspaceId,
          actorId: input.actorId,
          correlationId: input.correlationId,
          action: "catalog.chunk.write",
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
      const [batch] = await tx
        .select()
        .from(importBatches)
        .where(
          and(
            eq(importBatches.id, input.batchId),
            eq(importBatches.workspaceId, input.workspaceId),
          ),
        )
        .for("update")
        .limit(1);
      if (!batch) throw new Error(`Import batch not found: ${input.batchId}`);

      for (const entry of input.entries) {
        if (!entry.valid) continue;
        const row = entry.row;
        const [product] = await tx
          .insert(products)
          .values({
            workspaceId: input.workspaceId,
            sourceSku: row.productSku,
            title: row.title,
            description: row.description ?? null,
          })
          .onConflictDoUpdate({
            target: [products.workspaceId, products.sourceSku],
            set: {
              title: row.title,
              description: row.description ?? null,
              updatedAt: now,
            },
          })
          .returning({ id: products.id });
        if (!product) throw new Error(`Product upsert failed for row ${row.rowNumber}`);
        await tx
          .insert(productVariants)
          .values({
            workspaceId: input.workspaceId,
            productId: product.id,
            sourceSku: row.variantSku,
            name: row.variantName,
            priceCents: row.priceCents,
            costCents: row.costCents ?? null,
            stock: row.stock,
          })
          .onConflictDoUpdate({
            target: [productVariants.workspaceId, productVariants.sourceSku],
            set: {
              productId: product.id,
              name: row.variantName,
              priceCents: row.priceCents,
              costCents: row.costCents ?? null,
              stock: row.stock,
              updatedAt: now,
            },
          });
      }

      await tx
        .update(importBatches)
        .set({
          status: "RUNNING",
          successCount: batch.successCount + successCount,
          failureCount: batch.failureCount + failureCount,
          errorReportCsv: batch.errorReportCsv + input.errorReportAppend,
          updatedAt: now,
        })
        .where(eq(importBatches.id, input.batchId));
      await tx
        .insert(jobCheckpoints)
        .values({
          jobRunId: input.jobRunId,
          workspaceId: input.workspaceId,
          sequence: input.sequence,
          step: "PROCESS_ROWS",
          cursor: input.cursor,
          data: { batchId: input.batchId },
        })
        .onConflictDoNothing();
      await tx
        .update(jobRuns)
        .set({
          processedItems: input.cursor,
          currentStep: "PROCESS_ROWS",
          leaseOwner: input.workerId,
          leaseExpiresAt: new Date(now.getTime() + input.leaseMs),
          heartbeatAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(jobRuns.id, input.jobRunId),
            eq(jobRuns.workspaceId, input.workspaceId),
            eq(jobRuns.leaseOwner, input.workerId),
            eq(jobRuns.fencingToken, input.fencingToken),
          ),
        );
      return true;
    });
  }

  async finishImport(input: {
    batchId: string;
    jobRunId: string;
    workspaceId: string;
    workerId: string;
    fencingToken: number;
    actorId: string;
    correlationId: string;
    status: "COMPLETED" | "CANCELLED" | "FAILED";
    errorMessage?: string;
  }) {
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
        .where(
          and(
            eq(jobRuns.id, input.jobRunId),
            eq(jobRuns.workspaceId, input.workspaceId),
            eq(jobRuns.status, sourceStatus),
            eq(jobRuns.leaseOwner, input.workerId),
            eq(jobRuns.fencingToken, input.fencingToken),
            gt(jobRuns.leaseExpiresAt, now),
          ),
        )
        .returning({ id: jobRuns.id });
      if (!job) {
        await tx.insert(auditEvents).values({
          workspaceId: input.workspaceId,
          actorId: input.actorId,
          correlationId: input.correlationId,
          action: `catalog.finish.${input.status.toLowerCase()}`,
          entityType: "JobRun",
          entityId: input.jobRunId,
          result: "DENIED",
          metadata: {
            reason: "invalid_source_stale_owner_token_or_lease",
            fencingToken: input.fencingToken,
          },
        });
        return false;
      }
      await tx
        .update(importBatches)
        .set({ status: input.status, updatedAt: now })
        .where(
          and(
            eq(importBatches.id, input.batchId),
            eq(importBatches.workspaceId, input.workspaceId),
            eq(importBatches.jobRunId, input.jobRunId),
          ),
        );
      await tx.insert(auditEvents).values({
        workspaceId: input.workspaceId,
        actorId: input.actorId,
        correlationId: input.correlationId,
        action: `catalog.finish.${input.status.toLowerCase()}`,
        entityType: "JobRun",
        entityId: input.jobRunId,
        result: "SUCCESS",
        metadata: {
          status: input.status,
          fencingToken: input.fencingToken,
        },
      });
      return true;
    });
  }
}
