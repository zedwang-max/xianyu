import { describe, expect, it } from "vitest";
import {
  approvalMatchesAction,
  createApprovalRequest,
  createPlatformAction,
  hashPayload,
  transitionPlatformAction,
} from "../index.js";

describe("platform action safety", () => {
  it("hashes equivalent payloads deterministically", () => {
    expect(hashPayload({ b: 2, a: { y: 2, x: 1 } })).toBe(hashPayload({ a: { x: 1, y: 2 }, b: 2 }));
  });

  it("invalidates approval when payload changes", () => {
    let action = createPlatformAction({
      workspaceId: "workspace-1",
      actionType: "listing.publish",
      capability: "listing.write",
      payload: { title: "原始标题" },
      businessOperationId: "operation-1",
    });
    action = transitionPlatformAction(action, "VALIDATED");
    action = transitionPlatformAction(action, "AWAITING_APPROVAL");
    const approval = { ...createApprovalRequest(action), status: "APPROVED" as const };

    expect(approvalMatchesAction(approval, action)).toBe(true);
    expect(
      approvalMatchesAction(approval, {
        ...action,
        payload: { title: "修改后的标题" },
        payloadHash: hashPayload({ title: "修改后的标题" }),
      }),
    ).toBe(false);
  });
});
