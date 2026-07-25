import { randomUUID } from "node:crypto";

export interface AuditEvent {
  id: string;
  workspaceId: string;
  actorId: string;
  correlationId: string;
  action: string;
  entityType: string;
  entityId: string;
  payloadHash?: string;
  adapter?: string;
  result: "SUCCESS" | "DENIED" | "FAILED" | "PENDING";
  metadata: Readonly<Record<string, string | number | boolean | null>>;
  createdAt: Date;
}

export function createAuditEvent(input: Omit<AuditEvent, "id" | "createdAt">): AuditEvent {
  return { ...input, id: randomUUID(), createdAt: new Date() };
}
