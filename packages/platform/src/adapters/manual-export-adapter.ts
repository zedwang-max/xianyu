import { deniedCapabilitySnapshot, type PlatformAction } from "@xianyu/domain";
import type {
  ActionResult,
  PlatformAdapter,
  ReconciliationResult,
  ValidationResult,
} from "../ports/platform-adapter.js";

export class ManualExportAdapter implements PlatformAdapter {
  readonly id = "manual-export";

  async describeCapabilities() {
    return deniedCapabilitySnapshot();
  }

  async validateAction(): Promise<ValidationResult> {
    return {
      valid: false,
      reasons: ["手工导出适配器只生成本地发布包，不执行任何平台动作。"],
    };
  }

  async executeApprovedAction(_action: PlatformAction): Promise<ActionResult> {
    return {
      status: "FAILED",
      message: "请导出发布包后，在闲鱼官方客户端中由账号本人手工操作。",
    };
  }

  async reconcileAction(_action: PlatformAction): Promise<ReconciliationResult> {
    return { status: "FAILED", message: "手工操作需由用户在工作台确认结果。" };
  }
}
