import type { CapabilitySnapshot, PlatformAction, PlatformActionIntent } from "@xianyu/domain";

export interface ValidationResult {
  valid: boolean;
  reasons: readonly string[];
}

export interface ActionResult {
  status: "SUCCEEDED" | "FAILED" | "UNCERTAIN";
  externalReference?: string;
  message?: string;
}

export interface ReconciliationResult {
  status: "SUCCEEDED" | "FAILED" | "STILL_UNCERTAIN";
  externalReference?: string;
  message?: string;
}

export interface PlatformAdapter {
  readonly id: string;
  describeCapabilities(): Promise<CapabilitySnapshot>;
  validateAction(action: PlatformActionIntent): Promise<ValidationResult>;
  executeApprovedAction(action: PlatformAction): Promise<ActionResult>;
  reconcileAction(action: PlatformAction): Promise<ReconciliationResult>;
}
