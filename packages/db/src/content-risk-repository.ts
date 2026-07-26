import { and, desc, eq } from "drizzle-orm";
import type { ContentRuleSeverity, ContentRiskRule } from "@xianyu/domain";
import type { Database } from "./client.js";
import { contentRules, contentScans } from "./schema/index.js";

export class ContentRiskRepository {
  constructor(private readonly db: Database) {}

  async createRule(input: {
    workspaceId: string;
    term: string;
    normalizedTerm: string;
    severity: ContentRuleSeverity;
    category: string;
    suggestion?: string;
  }) {
    const [created] = await this.db
      .insert(contentRules)
      .values({
        workspaceId: input.workspaceId,
        term: input.term,
        normalizedTerm: input.normalizedTerm,
        severity: input.severity,
        category: input.category,
        suggestion: input.suggestion || null,
      })
      .onConflictDoNothing({
        target: [contentRules.workspaceId, contentRules.normalizedTerm],
      })
      .returning();
    if (created) return { rule: created, duplicate: false };

    const [existing] = await this.db
      .select()
      .from(contentRules)
      .where(
        and(
          eq(contentRules.workspaceId, input.workspaceId),
          eq(contentRules.normalizedTerm, input.normalizedTerm),
        ),
      )
      .limit(1);
    if (!existing) throw new Error("Content rule conflict could not be resolved");
    return { rule: existing, duplicate: true };
  }

  async listRules(workspaceId: string, limit = 501): Promise<ContentRiskRule[]> {
    const rows = await this.db
      .select()
      .from(contentRules)
      .where(eq(contentRules.workspaceId, workspaceId))
      .orderBy(desc(contentRules.createdAt))
      .limit(limit);
    return rows.map((row) => ({
      id: row.id,
      term: row.term,
      severity: row.severity,
      category: row.category,
      suggestion: row.suggestion,
      enabled: row.enabled,
    }));
  }

  async listActiveRules(workspaceId: string, limit = 501): Promise<ContentRiskRule[]> {
    const rows = await this.db
      .select()
      .from(contentRules)
      .where(and(eq(contentRules.workspaceId, workspaceId), eq(contentRules.enabled, true)))
      .orderBy(desc(contentRules.createdAt))
      .limit(limit);
    return rows.map((row) => ({
      id: row.id,
      term: row.term,
      severity: row.severity,
      category: row.category,
      suggestion: row.suggestion,
      enabled: row.enabled,
    }));
  }

  async disableRule(id: string, workspaceId: string) {
    const [updated] = await this.db
      .update(contentRules)
      .set({ enabled: false, updatedAt: new Date() })
      .where(and(eq(contentRules.id, id), eq(contentRules.workspaceId, workspaceId)))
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
