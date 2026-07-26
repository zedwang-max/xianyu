import type { Database } from "./client.js";
import { auditEvents } from "./schema/index.js";

export interface RecordAuditEventInput {
  workspaceId: string;
  actorId: string;
  correlationId: string;
  action: string;
  entityType: string;
  entityId: string;
  result: "SUCCESS" | "DENIED" | "FAILED" | "PENDING";
  metadata?: Record<string, unknown>;
}

export class AuditRepository {
  constructor(private readonly db: Database) {}

  async record(input: RecordAuditEventInput) {
    const [event] = await this.db
      .insert(auditEvents)
      .values({
        ...input,
        metadata: input.metadata ?? {},
      })
      .returning();
    if (!event) throw new Error("Audit event insert failed");
    return event;
  }
}
