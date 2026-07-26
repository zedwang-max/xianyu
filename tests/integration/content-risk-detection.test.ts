import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ContentRiskRepository, createDatabase } from "../../packages/db/src/index.js";
import { normalizeContentRiskTerm, scanContentRisk } from "../../packages/domain/src/index.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for content-risk integration tests");
const workspaceA = `test-risk-a-${randomUUID()}`;
const workspaceB = `test-risk-b-${randomUUID()}`;
const ownerUserId = `test-risk-owner-${randomUUID()}`;
const database = createDatabase(databaseUrl, 1);

describe("content risk database integration", () => {
  let repository: ContentRiskRepository;

  beforeAll(async () => {
    await database.sql`select 1`;
    await database.sql`
      insert into users (id, display_name)
      values (${ownerUserId}, 'Synthetic risk owner')
    `;
    await database.sql`
      insert into workspaces (id, name, owner_user_id)
      values
        (${workspaceA}, 'Risk A', ${ownerUserId}),
        (${workspaceB}, 'Risk B', ${ownerUserId})
    `;
    repository = new ContentRiskRepository(database.db);
  });

  afterAll(async () => {
    await database.sql`delete from content_scans where workspace_id in (${workspaceA}, ${workspaceB})`;
    await database.sql`delete from content_rules where workspace_id in (${workspaceA}, ${workspaceB})`;
    await database.sql`delete from workspaces where id in (${workspaceA}, ${workspaceB})`;
    await database.sql`delete from users where id = ${ownerUserId}`;
    await database.sql.end();
  });

  it("isolates normalized rules by workspace and prevents duplicates", async () => {
    const create = (workspaceId: string, term: string) =>
      repository.createRule({
        workspaceId,
        term,
        normalizedTerm: normalizeContentRiskTerm(term),
        severity: "BLOCK",
        category: "synthetic-test",
        suggestion: "删除合成测试文本",
      });

    const first = await create(workspaceA, "测试禁词");
    const duplicate = await create(workspaceA, "测 试-禁词");
    const otherWorkspace = await create(workspaceB, "测试禁词");

    expect(first.duplicate).toBe(false);
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.rule.id).toBe(first.rule.id);
    expect(otherWorkspace.duplicate).toBe(false);
    expect(otherWorkspace.rule.id).not.toBe(first.rule.id);

    expect(await repository.disableRule(first.rule.id, workspaceB)).toBeUndefined();
    expect(await repository.disableRule(first.rule.id, workspaceA)).toMatchObject({
      enabled: false,
    });
    expect(await repository.listActiveRules(workspaceA)).toHaveLength(0);
    expect(await repository.listActiveRules(workspaceB)).toHaveLength(1);
  });

  it("stores only hash and aggregate scan metadata", async () => {
    const rules = await repository.listActiveRules(workspaceB);
    const result = scanContentRisk("包含测 试-禁词的文案", rules);
    const scan = await repository.recordScan({
      workspaceId: workspaceB,
      contentHash: "a".repeat(64),
      characterCount: 12,
      blockCount: result.blockCount,
      warningCount: result.warningCount,
      truncated: result.truncated,
    });

    expect(scan).toMatchObject({
      workspaceId: workspaceB,
      contentHash: "a".repeat(64),
      blockCount: 1,
      warningCount: 0,
    });
    const columns = await database.sql`
      select column_name
      from information_schema.columns
      where table_schema = 'public' and table_name = 'content_scans'
    `;
    const columnNames = columns.map((row) => (row as { column_name: string }).column_name);
    expect(columnNames).not.toContain("source_text");
    expect(columnNames).not.toContain("content");
  });
});
