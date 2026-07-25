import type { PlatformAction, PlatformActionStatus } from "./platform-action.js";

const transitions: Readonly<Record<PlatformActionStatus, readonly PlatformActionStatus[]>> = {
  DRAFT: ["VALIDATED", "CANCELLED"],
  VALIDATED: ["AWAITING_APPROVAL", "FAILED"],
  AWAITING_APPROVAL: ["APPROVED", "REJECTED", "CANCELLED"],
  APPROVED: ["EXECUTING", "CANCELLED"],
  REJECTED: [],
  EXECUTING: ["SUCCEEDED", "FAILED", "UNCERTAIN", "CANCELLATION_REQUESTED"],
  CANCELLATION_REQUESTED: ["CANCELLED", "SUCCEEDED", "FAILED", "UNCERTAIN"],
  CANCELLED: [],
  SUCCEEDED: [],
  FAILED: [],
  UNCERTAIN: ["EXECUTING", "SUCCEEDED", "FAILED"],
};

export function transitionPlatformAction(
  action: PlatformAction,
  nextStatus: PlatformActionStatus,
): PlatformAction {
  if (!transitions[action.status].includes(nextStatus)) {
    throw new Error(`Invalid platform action transition: ${action.status} -> ${nextStatus}`);
  }
  return { ...action, status: nextStatus, updatedAt: new Date() };
}
