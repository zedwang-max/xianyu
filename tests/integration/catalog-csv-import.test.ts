import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CatalogRepository,
  JobRunRepository,
  createDatabase,
} from "../../packages/db/src/index.js";
import { parseCatalogCsv } from "../../packages/domain/src/index.js";

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;
const workspaceA = `test-catalog-a-${randomUUID()}`;
const workspaceB = `test-catalog-b-${randomUUID()}`;
const workspaceC = `test-catalog-c-${randomUUID()}`;
const database = databaseUrl ? createDatabase(databaseUrl, 1) : undefined;

suite("catalog CSV database integration", () => {
  let catalogRepository: CatalogRepository;
  let jobRepository: JobRunRepository;
  const csv = [
    "product_sku,title,variant_sku,variant_name,price,stock",
    "P-1,测试商品,V-1,默认,12.50,3",
  ].join("\n");
  const parsed = parseCatalogCsv(new TextEncoder().encode(csv));

  beforeAll(async () => {
    await database!.sql`select 1`;
    catalogRepository = new CatalogRepository(database!.db);
    jobRepository = new JobRunRepository(database!.db);
  });

  afterAll(async () => {
    await database!
      .sql`delete from product_variants where workspace_id in (${workspaceA}, ${workspaceB}, ${workspaceC})`;
    await database!
      .sql`delete from products where workspace_id in (${workspaceA}, ${workspaceB}, ${workspaceC})`;
    await database!
      .sql`delete from job_runs where workspace_id in (${workspaceA}, ${workspaceB}, ${workspaceC})`;
    await database!.sql.end();
  });

  it("is idempotent per workspace while keeping workspaces isolated", async () => {
    const create = async (workspaceId: string) => {
      const id = randomUUID();
      const jobRunId = randomUUID();
      return catalogRepository.createImport({
        id,
        jobRunId,
        workspaceId,
        filename: "catalog.csv",
        fileHash: parsed.fileHash,
        sourceContent: parsed.text,
        totalRows: parsed.entries.length,
      });
    };

    const first = await create(workspaceA);
    const duplicate = await create(workspaceA);
    const otherWorkspace = await create(workspaceB);
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.batch.id).toBe(first.batch.id);
    expect(otherWorkspace.duplicate).toBe(false);
    expect(otherWorkspace.batch.id).not.toBe(first.batch.id);

    for (const created of [first, otherWorkspace]) {
      await jobRepository.acquireLease(created.batch.jobRunId, "integration-worker", 30_000);
      await catalogRepository.processChunk({
        batchId: created.batch.id,
        jobRunId: created.batch.jobRunId,
        workspaceId: created.batch.workspaceId,
        workerId: "integration-worker",
        leaseMs: 30_000,
        sequence: 1,
        cursor: 1,
        entries: parsed.entries,
        errorReportAppend: "",
      });
      await catalogRepository.finishImport(created.batch.id, created.batch.jobRunId, "COMPLETED");
    }

    const products = await database!.sql`
      select workspace_id, count(*)::int as count
      from products
      where workspace_id in (${workspaceA}, ${workspaceB})
      group by workspace_id
      order by workspace_id
    `;
    expect(products).toHaveLength(2);
    expect(products.every((row) => row.count === 1)).toBe(true);
  });

  it("preserves cancellation when an in-flight chunk checkpoints", async () => {
    const created = await catalogRepository.createImport({
      id: randomUUID(),
      jobRunId: randomUUID(),
      workspaceId: workspaceC,
      filename: "catalog.csv",
      fileHash: parsed.fileHash,
      sourceContent: parsed.text,
      totalRows: parsed.entries.length,
    });
    await jobRepository.acquireLease(created.batch.jobRunId, "integration-worker", 30_000);
    await jobRepository.requestCancellation(created.batch.jobRunId);
    await catalogRepository.processChunk({
      batchId: created.batch.id,
      jobRunId: created.batch.jobRunId,
      workspaceId: workspaceC,
      workerId: "integration-worker",
      leaseMs: 30_000,
      sequence: 1,
      cursor: 1,
      entries: parsed.entries,
      errorReportAppend: "",
    });

    const job = await jobRepository.find(created.batch.jobRunId);
    expect(job?.status).toBe("CANCELLATION_REQUESTED");
    expect(job?.processedItems).toBe(1);
  });
});
