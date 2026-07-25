import { deniedCapabilitySnapshot, type PlatformAction } from "@xianyu/domain";
import type {
  ActionResult,
  PlatformAdapter,
  ReconciliationResult,
  ValidationResult,
} from "../ports/platform-adapter.js";

export class UnavailablePlatformAdapter implements PlatformAdapter {
  readonly id = "unavailable";

  async describeCapabilities() {
    return deniedCapabilitySnapshot();
  }

  async validateAction(): Promise<ValidationResult> {
    return {
      valid: false,
      reasons: ["未配置经过官方授权的平台适配器，所有平台动作默认拒绝。"],
    };
  }

  async executeApprovedAction(_action: PlatformAction): Promise<ActionResult> {
    return {
      status: "FAILED",
      message: "平台动作不可用。不得降级到 Cookie、私有接口、爬虫或 RPA。",
    };
  }

  async reconcileAction(_action: PlatformAction): Promise<ReconciliationResult> {
    return { status: "FAILED", message: "平台适配器不可用，无法对账。" };
  }
}
