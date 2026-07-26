import { describe, expect, it } from "vitest";
import {
  normalizeLocalContentRiskTerm,
  scanLocalContentRisk,
} from "./local-content-risk-review.js";
import type { ContentRiskRule } from "@xianyu/domain";

const rule = (term: string): ContentRiskRule => ({
  id: `rule-${term}`,
  term,
  severity: "BLOCK",
  category: "synthetic-test",
  suggestion: "人工复核",
  enabled: true,
});

describe("local content risk language adapter", () => {
  it("normalizes traditional and simplified Chinese to one identity", () => {
    expect(normalizeLocalContentRiskTerm("隱私資料")).toBe(
      normalizeLocalContentRiskTerm("隐私资料"),
    );
    const result = scanLocalContentRisk("請勿公開隱私資料", [rule("隐私资料")]);
    expect(result.matches[0]).toMatchObject({
      matchMode: "EXACT",
      matchedText: "隱私資料",
    });
  });

  it("detects a Chinese homophone evasion and preserves its source range", () => {
    const text = "出售墙纸配件";
    const result = scanLocalContentRisk(text, [rule("枪支")]);
    expect(result.matches).toEqual([
      expect.objectContaining({
        matchMode: "HOMOPHONE",
        matchedText: "墙纸",
        start: 2,
        end: 4,
      }),
    ]);
  });

  it("does not match an English rule inside a longer English token", () => {
    expect(scanLocalContentRisk("classic item", [rule("ass")]).matches).toHaveLength(0);
    expect(scanLocalContentRisk("marked as ass", [rule("ass")]).matches).toHaveLength(1);
  });
});
