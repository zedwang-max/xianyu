import { describe, expect, it } from "vitest";
import { createPlatformAction } from "@xianyu/domain";
import { PlatformAdapterRegistry } from "@xianyu/platform";

describe("foundation integration", () => {
  it("falls back to the unavailable adapter for unknown IDs", async () => {
    const registry = new PlatformAdapterRegistry();
    const adapter = registry.get("non-existent-adapter");
    const result = await adapter.validateAction(
      createPlatformAction({
        workspaceId: "workspace-1",
        actionType: "listing.publish",
        capability: "listing.write",
        payload: { title: "test" },
        businessOperationId: "operation-1",
      }),
    );
    expect(adapter.id).toBe("unavailable");
    expect(result.valid).toBe(false);
  });
});
