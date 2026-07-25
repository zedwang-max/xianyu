import { createHash, randomUUID } from "node:crypto";
import type { PlatformCapability } from "./capabilities.js";

export const platformActionStatuses = [
  "DRAFT",
  "VALIDATED",
  "AWAITING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "EXECUTING",
  "CANCELLATION_REQUESTED",
  "CANCELLED",
  "SUCCEEDED",
  "FAILED",
  "UNCERTAIN",
] as const;

export type PlatformActionStatus = (typeof platformActionStatuses)[number];

export interface PlatformActionIntent {
  workspaceId: string;
  connectionId?: string;
  actionType: string;
  targetExternalId?: string;
  capability: PlatformCapability;
  payload: Readonly<Record<string, unknown>>;
  businessOperationId: string;
}

export interface PlatformAction extends PlatformActionIntent {
  id: string;
  payloadHash: string;
  idempotencyKey: string;
  status: PlatformActionStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface ApprovalRequest {
  id: string;
  actionId: string;
  payloadHash: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED";
  decidedBy?: string;
  decidedAt?: Date;
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, sortValue(entry)]),
    );
  }
  return value;
}

export function normalizePayload(payload: Readonly<Record<string, unknown>>): string {
  return JSON.stringify(sortValue(payload));
}

export function hashPayload(payload: Readonly<Record<string, unknown>>): string {
  return createHash("sha256").update(normalizePayload(payload)).digest("hex");
}

export function buildIdempotencyKey(intent: PlatformActionIntent, payloadHash: string): string {
  return [
    intent.workspaceId,
    intent.connectionId ?? "manual",
    intent.actionType,
    intent.targetExternalId ?? "none",
    payloadHash,
    intent.businessOperationId,
  ].join(":");
}

export function createPlatformAction(intent: PlatformActionIntent): PlatformAction {
  const now = new Date();
  const payloadHash = hashPayload(intent.payload);
  return {
    ...intent,
    id: randomUUID(),
    payloadHash,
    idempotencyKey: buildIdempotencyKey(intent, payloadHash),
    status: "DRAFT",
    createdAt: now,
    updatedAt: now,
  };
}

export function createApprovalRequest(action: PlatformAction): ApprovalRequest {
  if (action.status !== "AWAITING_APPROVAL") {
    throw new Error("Only actions awaiting approval can create an approval request");
  }
  return {
    id: randomUUID(),
    actionId: action.id,
    payloadHash: action.payloadHash,
    status: "PENDING",
  };
}

export function approvalMatchesAction(approval: ApprovalRequest, action: PlatformAction): boolean {
  return (
    approval.status === "APPROVED" &&
    approval.actionId === action.id &&
    approval.payloadHash === action.payloadHash
  );
}
