import { describe, expect, it } from "vitest";
import { addCheckpoint, createJobRun, requestJobCancellation } from "../index.js";

describe("job run", () => {
  it("records resumable checkpoints and cancellation", () => {
    const initial = createJobRun({ workspaceId: "workspace-1", type: "demo", totalItems: 20 });
    const checkpointed = addCheckpoint(initial, {
      step: "PROCESS_ITEMS",
      cursor: 5,
      data: { lastProductId: "product-5" },
    });
    const cancelling = requestJobCancellation({ ...checkpointed, status: "RUNNING" });

    expect(checkpointed.lastCheckpoint?.sequence).toBe(1);
    expect(checkpointed.processedItems).toBe(5);
    expect(cancelling.status).toBe("CANCELLATION_REQUESTED");
  });
});
