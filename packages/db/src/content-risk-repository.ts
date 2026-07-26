import { and, desc, eq, sql } from "drizzle-orm";
import {
  DEFAULT_CONTENT_RISK_RULES,
  MAX_ACTIVE_CONTENT_RULES,
  normalizeContentRiskTerm,
  type ContentRuleSeverity,
  type ContentRiskRule,
} from "@xianyu/domain";
import type { Database } from "./client.js";
import { contentRules, contentScans } from "./schema/index.js";

export function createDefaultContentRuleRows(workspaceId: string) {
  return DEFAULT_CONTENT_RISK_RULES.map((rule) => ({
    workspaceId,
    term: rule.term,
    normalizedTerm: normalizeContentRiskTerm(rule.term),
    severity: rule.severity,
    category: rule.category,
    suggestion: rule.suggestion,
    builtIn: true,
    seedKey: rule.key,
    sourceId: rule.sourceId,
  }));
}

function toDomainRule(row: typeof contentRules.$inferSelect): ContentRiskRule {
  return {
    id: row.id,
    term: row.term,
    severity: row.severity,
    category: row.category,
    suggestion: row.suggestion,
    enabled: row.enabled,
    builtIn: row.builtIn,
    sourceId: row.sourceId,
  };
}

export class ContentRiskRepository {
  constructor(private readonly db: Database) {}

  async seedDefaultRules(workspaceId: string) {
    return this.db
      .insert(contentRules)
      .values(createDefaultContentRuleRows(workspaceId))
      .onConflictDoNothing({
        target: [contentRules.workspaceId, contentRules.seedKey],
      })
      .returning();
  }

  async createRule(input: {
    workspaceId: string;
    term: string;
    normalizedTerm: string;
    severity: ContentRuleSeverity;
    category: string;
    suggestion?: string;
  }) {
    return this.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${input.workspaceId}, 20260726))`,
      );
      const [existing] = await tx
        .select()
        .from(contentRules)
        .where(
          and(
            eq(contentRules.workspaceId, input.workspaceId),
            eq(contentRules.normalizedTerm, input.normalizedTerm),
          ),
        )
        .limit(1);
      if (existing) return { rule: existing, duplicate: true, limitReached: false };

      const [active] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(contentRules)
        .where(
          and(eq(contentRules.workspaceId, input.workspaceId), eq(contentRules.enabled, true)),
        );
      if ((active?.count ?? 0) >= MAX_ACTIVE_CONTENT_RULES) {
        return { rule: undefined, duplicate: false, limitReached: true };
      }

      const [created] = await tx
        .insert(contentRules)
        .values({
          workspaceId: input.workspaceId,
          term: input.term,
          normalizedTerm: input.normalizedTerm,
          severity: input.severity,
          category: input.category,
          suggestion: input.suggestion || null,
        })
        .returning();
      if (!created) throw new Error("Content rule insert did not return a row");
      return { rule: created, duplicate: false, limitReached: false };
    });
  }

  async listRules(workspaceId: string, limit = 501): Promise<ContentRiskRule[]> {
    const rows = await this.db
      .select()
      .from(contentRules)
      .where(eq(contentRules.workspaceId, workspaceId))
      .orderBy(desc(contentRules.createdAt))
      .limit(limit);
    return rows.map(toDomainRule);
  }

  async listActiveRules(workspaceId: string, limit = 501): Promise<ContentRiskRule[]> {
    const rows = await this.db
      .select()
      .from(contentRules)
      .where(and(eq(contentRules.workspaceId, workspaceId), eq(contentRules.enabled, true)))
      .orderBy(desc(contentRules.createdAt))
      .limit(limit);
    return rows.map(toDomainRule);
  }

  async disableRule(id: string, workspaceId: string) {
    const [updated] = await this.db
      .update(contentRules)
      .set({ enabled: false, updatedAt: new Date() })
      .where(
        and(
          eq(contentRules.id, id),
          eq(contentRules.workspaceId, workspaceId),
          eq(contentRules.builtIn, false),
        ),
      )
      .returning();
    return updated;
  }

  async recordScan(input: {
    workspaceId: string;
    contentHash: string;
    characterCount: number;
    blockCount: number;
    warningCount: number;
    truncated: boolean;
  }) {
    const [scan] = await this.db.insert(contentScans).values(input).returning();
    if (!scan) throw new Error("Content scan audit insert failed");
    return scan;
  }
}
