import { describe, expect, it } from "vitest";
import { createPlatformAction } from "@xianyu/domain";
import { ManualExportAdapter, UnavailablePlatformAdapter } from "@xianyu/platform";

describe.each([new UnavailablePlatformAdapter(), new ManualExportAdapter()])(
  "platform adapter contract: $id",
  (adapter) => {
    it("denies all capabilities by default", async () => {
      const capabilities = await adapter.describeCapabilities();
      expect(Object.values(capabilities).every((mode) => mode === "DENIED")).toBe(true);
    });

    it("cannot execute a platform write", async () => {
      const action = createPlatformAction({
        workspaceId: "workspace-1",
        actionType: "conversation.reply",
        capability: "conversation.reply",
        payload: { text: "你好" },
        businessOperationId: "operation-1",
      });
      expect((await adapter.executeApprovedAction(action)).status).not.toBe("SUCCEEDED");
    });
  },
);
