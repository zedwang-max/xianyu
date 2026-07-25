import {
  approvalMatchesAction,
  createAuditEvent,
  isWriteCapability,
  transitionPlatformAction,
  type ApprovalRequest,
  type AuditEvent,
  type CapabilityMode,
  type PlatformAction,
} from "@xianyu/domain";
import type { PlatformAdapterRegistry } from "@xianyu/platform";

export interface ActionPolicy {
  platformWritesEnabled: boolean;
  capabilityMode: CapabilityMode;
}

export interface ActionExecution {
  action: PlatformAction;
  auditEvent: AuditEvent;
}

export class PlatformActionOrchestrator {
  constructor(private readonly registry: PlatformAdapterRegistry) {}

  async prepare(
    action: PlatformAction,
    adapterId: string,
    policy: ActionPolicy,
    actorId: string,
    correlationId: string,
  ): Promise<ActionExecution> {
    const adapter = this.registry.get(adapterId);
    const validation = await adapter.validateAction(action);
    const denied =
      !validation.valid ||
      policy.capabilityMode === "DENIED" ||
      (isWriteCapability(action.capability) && !policy.platformWritesEnabled) ||
      (isWriteCapability(action.capability) && policy.capabilityMode !== "WRITE_WITH_APPROVAL");

    if (denied) {
      const failed = transitionPlatformAction(
        transitionPlatformAction(action, "VALIDATED"),
        "FAILED",
      );
      return {
        action: failed,
        auditEvent: createAuditEvent({
          workspaceId: action.workspaceId,
          actorId,
          correlationId,
          action: action.actionType,
          entityType: "platform_action",
          entityId: action.id,
          payloadHash: action.payloadHash,
          adapter: adapter.id,
          result: "DENIED",
          metadata: { reasons: validation.reasons.join("; ") || "capability denied" },
        }),
      };
    }

    const awaitingApproval = transitionPlatformAction(
      transitionPlatformAction(action, "VALIDATED"),
      "AWAITING_APPROVAL",
    );
    return {
      action: awaitingApproval,
      auditEvent: createAuditEvent({
        workspaceId: action.workspaceId,
        actorId,
        correlationId,
        action: action.actionType,
        entityType: "platform_action",
        entityId: action.id,
        payloadHash: action.payloadHash,
        adapter: adapter.id,
        result: "PENDING",
        metadata: { status: "AWAITING_APPROVAL" },
      }),
    };
  }

  async execute(
    action: PlatformAction,
    approval: ApprovalRequest,
    adapterId: string,
    actorId: string,
    correlationId: string,
  ): Promise<ActionExecution> {
    if (!approvalMatchesAction(approval, action)) {
      throw new Error("Approval does not match the current platform action payload");
    }
    const adapter = this.registry.get(adapterId);
    const approved = transitionPlatformAction(action, "APPROVED");
    const executing = transitionPlatformAction(approved, "EXECUTING");
    const result = await adapter.executeApprovedAction(executing);
    const status =
      result.status === "SUCCEEDED"
        ? "SUCCEEDED"
        : result.status === "UNCERTAIN"
          ? "UNCERTAIN"
          : "FAILED";
    const completed = transitionPlatformAction(executing, status);
    return {
      action: completed,
      auditEvent: createAuditEvent({
        workspaceId: action.workspaceId,
        actorId,
        correlationId,
        action: action.actionType,
        entityType: "platform_action",
        entityId: action.id,
        payloadHash: action.payloadHash,
        adapter: adapter.id,
        result: result.status === "SUCCEEDED" ? "SUCCESS" : "FAILED",
        metadata: {
          message: result.message ?? null,
          externalReference: result.externalReference ?? null,
        },
      }),
    };
  }
}
