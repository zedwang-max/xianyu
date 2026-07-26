import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  normalizeLocalContentRiskTerm,
  scanLocalContentRisk,
} from "../../packages/application/src/index.js";
import {
  AuthRepository,
  ContentRiskRepository,
  createDatabase,
} from "../../packages/db/src/index.js";
import {
  DEFAULT_CONTENT_RISK_RULES,
  MAX_ACTIVE_CONTENT_RULES,
} from "../../packages/domain/src/index.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for content-risk integration tests");
const workspaceA = `test-risk-a-${randomUUID()}`;
const workspaceB = `test-risk-b-${randomUUID()}`;
const workspaceLimit = `test-risk-limit-${randomUUID()}`;
const workspaceRace = `test-risk-race-${randomUUID()}`;
const workspaceIds = [workspaceA, workspaceB, workspaceLimit, workspaceRace];
const ownerUserId = `test-risk-owner-${randomUUID()}`;
const database = createDatabase(databaseUrl, 4);
const migrationsFolder = fileURLToPath(new URL("../../packages/db/migrations/", import.meta.url));
const migrationFilenames = [
  "0000_foundation.sql",
  "0001_catalog_csv_import.sql",
  "0002_content_risk_detection.sql",
  "0003_auth_tenant_job_concurrency.sql",
  "0004_minimal_auth.sql",
  "0005_seeded_content_risk.sql",
  "0006_virtual_goods_risk_rules.sql",
] as const;

async function withTemporaryDatabase(
  label: string,
  run: (temporary: ReturnType<typeof createDatabase>) => Promise<void>,
) {
  const databaseName = `xianyu_${label}_${randomUUID().replaceAll("-", "")}`;
  if (!/^[a-z0-9_]+$/.test(databaseName)) throw new Error("Unsafe temporary database name");
  const adminUrl = new URL(databaseUrl);
  adminUrl.pathname = "/postgres";
  const temporaryUrl = new URL(databaseUrl);
  temporaryUrl.pathname = `/${databaseName}`;
  const admin = createDatabase(adminUrl.toString(), 1);
  let temporary: ReturnType<typeof createDatabase> | undefined;

  try {
    await admin.sql.unsafe(`create database "${databaseName}"`);
    temporary = createDatabase(temporaryUrl.toString(), 2);
    await run(temporary);
  } finally {
    await temporary?.sql.end();
    await admin.sql.unsafe(`drop database if exists "${databaseName}" with (force)`);
    await admin.sql.end();
  }
}

async function applySqlMigration(temporary: ReturnType<typeof createDatabase>, filename: string) {
  const migrationSql = await readFile(join(migrationsFolder, filename), "utf8");
  await temporary.sql.unsafe(migrationSql);
}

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
        (${workspaceB}, 'Risk B', ${ownerUserId}),
        (${workspaceLimit}, 'Risk limit', ${ownerUserId}),
        (${workspaceRace}, 'Risk race', ${ownerUserId})
    `;
    repository = new ContentRiskRepository(database.db);
    for (const workspaceId of workspaceIds) {
      await repository.seedDefaultRules(workspaceId);
    }
  });

  afterAll(async () => {
    await database.sql`delete from content_scans where workspace_id = any(${workspaceIds})`;
    await database.sql`delete from content_rules where workspace_id = any(${workspaceIds})`;
    await database.sql`delete from workspaces where id = any(${workspaceIds})`;
    await database.sql`delete from users where id = ${ownerUserId}`;
    await database.sql.end();
  });

  it("isolates normalized rules by workspace and prevents duplicates", async () => {
    const create = (workspaceId: string, term: string) =>
      repository.createRule({
        workspaceId,
        term,
        normalizedTerm: normalizeLocalContentRiskTerm(term),
        severity: "BLOCK",
        category: "synthetic-test",
        suggestion: "删除合成测试文本",
      });

    const first = await create(workspaceA, "测试禁词");
    const duplicate = await create(workspaceA, "测 试-禁词");
    const otherWorkspace = await create(workspaceB, "测试禁词");

    expect(first.duplicate).toBe(false);
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.rule!.id).toBe(first.rule!.id);
    expect(otherWorkspace.duplicate).toBe(false);
    expect(otherWorkspace.rule!.id).not.toBe(first.rule!.id);

    expect(await repository.disableRule(first.rule!.id, workspaceB)).toBeUndefined();
    expect(await repository.disableRule(first.rule!.id, workspaceA)).toMatchObject({
      enabled: false,
    });
    expect(await repository.listActiveRules(workspaceA)).toHaveLength(
      DEFAULT_CONTENT_RISK_RULES.length,
    );
    expect(await repository.listActiveRules(workspaceB)).toHaveLength(
      DEFAULT_CONTENT_RISK_RULES.length + 1,
    );
  });

  it("stores only hash and aggregate scan metadata", async () => {
    const rules = await repository.listActiveRules(workspaceB);
    const result = scanLocalContentRisk("包含测 试-禁词的文案", rules);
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

  it("seeds source-labelled categories idempotently and keeps built-ins enabled", async () => {
    expect(await repository.seedDefaultRules(workspaceA)).toHaveLength(0);
    const rules = await repository.listRules(workspaceA);
    const builtInRules = rules.filter((rule) => rule.builtIn);
    expect(builtInRules).toHaveLength(DEFAULT_CONTENT_RISK_RULES.length);
    expect(new Set(builtInRules.map((rule) => rule.category))).toEqual(
      new Set([
        "禁限售品类提示",
        "广告法绝对化用语",
        "隐私信息",
        "夸大承诺",
        "虚拟商品侵权风险",
        "虚拟商品虚假宣传",
      ]),
    );
    expect(builtInRules.every((rule) => rule.enabled && Boolean(rule.sourceId))).toBe(true);
    const builtIn = builtInRules[0];
    expect(await repository.disableRule(builtIn!.id, workspaceA)).toBeUndefined();
  });

  it("applies 0006 idempotently to a workspace that already received 0005", async () => {
    await withTemporaryDatabase("risk_migration", async (temporary) => {
      for (const filename of migrationFilenames.slice(0, 5)) {
        await applySqlMigration(temporary, filename);
      }

      const existingUserId = `migration-user-${randomUUID()}`;
      const existingWorkspaceId = `migration-workspace-${randomUUID()}`;
      await temporary.sql`
        insert into users (id, display_name)
        values (${existingUserId}, 'Existing migration user')
      `;
      await temporary.sql`
        insert into workspaces (id, name, owner_user_id)
        values (${existingWorkspaceId}, 'Existing migration workspace', ${existingUserId})
      `;
      await applySqlMigration(temporary, "0005_seeded_content_risk.sql");

      const [before] = await temporary.sql`
        select count(*)::int as count
        from content_rules
        where workspace_id = ${existingWorkspaceId} and built_in = true
      `;
      expect(before?.count).toBe(19);

      await applySqlMigration(temporary, "0006_virtual_goods_risk_rules.sql");
      await applySqlMigration(temporary, "0006_virtual_goods_risk_rules.sql");

      const rows = await temporary.sql`
        select term, severity, category, source_id
        from content_rules
        where workspace_id = ${existingWorkspaceId} and built_in = true
      `;
      expect(rows).toHaveLength(DEFAULT_CONTENT_RISK_RULES.length);
      expect(rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            term: "破解",
            severity: "BLOCK",
            category: "虚拟商品侵权风险",
            source_id: "prc-copyright-law-article-53",
          }),
          expect.objectContaining({
            term: "官方授权",
            severity: "WARN",
            category: "虚拟商品虚假宣传",
            source_id: "platform-listing-risk-heuristic",
          }),
          expect.objectContaining({
            term: "躺赚",
            severity: "WARN",
            category: "夸大承诺",
            source_id: "platform-listing-risk-heuristic",
          }),
        ]),
      );
    });
  });

  it("seeds the complete dictionary inside a new workspace bootstrap transaction", async () => {
    await withTemporaryDatabase("risk_bootstrap", async (temporary) => {
      for (const filename of migrationFilenames) {
        await applySqlMigration(temporary, filename);
      }
      const bootstrapWorkspaceId = randomUUID();
      const registered = await new AuthRepository(temporary.db).registerBootstrap({
        userId: randomUUID(),
        loginName: `bootstrap.${randomUUID()}`,
        passwordHash: "scrypt$YWJj$ZGVm",
        displayName: "Bootstrap dictionary owner",
        workspaceId: bootstrapWorkspaceId,
        workspaceName: "Bootstrap dictionary workspace",
      });
      expect(registered.kind).toBe("registered");

      const rows = await temporary.sql`
        select term, category, built_in, enabled
        from content_rules
        where workspace_id = ${bootstrapWorkspaceId}
      `;
      expect(rows).toHaveLength(DEFAULT_CONTENT_RISK_RULES.length);
      expect(rows.every((row) => row.built_in && row.enabled)).toBe(true);
      expect(rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ term: "共享账号", category: "虚拟商品侵权风险" }),
          expect.objectContaining({ term: "正版授权", category: "虚拟商品虚假宣传" }),
          expect.objectContaining({ term: "终身免费", category: "夸大承诺" }),
        ]),
      );
    });
  });

  it("enforces the active-rule limit atomically within each workspace", async () => {
    const fillWorkspace = async (workspaceId: string, count: number) => {
      await database.sql`
        insert into content_rules (
          workspace_id, term, normalized_term, severity, category, enabled
        )
        select
          ${workspaceId},
          'synthetic-limit-' || value,
          'syntheticlimit' || value,
          'WARN',
          'synthetic-limit',
          true
        from generate_series(1, ${count}) as value
      `;
    };
    await fillWorkspace(
      workspaceLimit,
      MAX_ACTIVE_CONTENT_RULES - DEFAULT_CONTENT_RISK_RULES.length,
    );
    const rejected = await repository.createRule({
      workspaceId: workspaceLimit,
      term: "limit rejected",
      normalizedTerm: "limitrejected",
      severity: "WARN",
      category: "synthetic-limit",
    });
    expect(rejected.limitReached).toBe(true);
    expect(rejected.rule).toBeUndefined();

    await fillWorkspace(
      workspaceRace,
      MAX_ACTIVE_CONTENT_RULES - DEFAULT_CONTENT_RISK_RULES.length - 1,
    );
    const createAtEdge = (suffix: string) =>
      repository.createRule({
        workspaceId: workspaceRace,
        term: `race ${suffix}`,
        normalizedTerm: `race${suffix}`,
        severity: "WARN",
        category: "synthetic-limit",
      });
    const raced = await Promise.all([createAtEdge("one"), createAtEdge("two")]);
    expect(raced.filter((result) => result.rule)).toHaveLength(1);
    expect(raced.filter((result) => result.limitReached)).toHaveLength(1);
    expect(await repository.listActiveRules(workspaceRace)).toHaveLength(MAX_ACTIVE_CONTENT_RULES);
  });
});
