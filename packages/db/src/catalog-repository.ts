import { and, eq } from "drizzle-orm";
import type { CatalogImportEntry } from "@xianyu/domain";
import type { Database } from "./client.js";
import {
  importBatches,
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
      .where(eq(jobRuns.id, batch.jobRunId))
      .limit(1);
    if (!job) return undefined;
    return { batch, job };
  }

  async findImportByJobRun(jobRunId: string) {
    const [batch] = await this.db
      .select()
      .from(importBatches)
      .where(eq(importBatches.jobRunId, jobRunId))
      .limit(1);
    return batch;
  }

  async processChunk(input: {
    batchId: string;
    jobRunId: string;
    workspaceId: string;
    workerId: string;
    leaseMs: number;
    sequence: number;
    cursor: number;
    entries: readonly CatalogImportEntry[];
    errorReportAppend: string;
  }) {
    const successCount = input.entries.filter((entry) => entry.valid).length;
    const failureCount = input.entries.length - successCount;
    const now = new Date();
    await this.db.transaction(async (tx) => {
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
        .where(and(eq(jobRuns.id, input.jobRunId), eq(jobRuns.leaseOwner, input.workerId)));
    });
  }

  async finishImport(
    batchId: string,
    jobRunId: string,
    status: "COMPLETED" | "CANCELLED" | "FAILED",
    errorMessage?: string,
  ) {
    await this.db.transaction(async (tx) => {
      await tx
        .update(importBatches)
        .set({ status, updatedAt: new Date() })
        .where(eq(importBatches.id, batchId));
      await tx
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
    });
  }
}
