import { describe, expect, it } from "vitest";
import {
  ContentRiskValidationError,
  DEFAULT_CONTENT_RISK_RULES,
  DEFAULT_CONTENT_RISK_RULE_VERSION,
  MAX_ACTIVE_CONTENT_RULES,
  MAX_CONTENT_SCAN_CHARACTERS,
  normalizeContentRiskTerm,
  scanContentRisk,
  type ContentRiskRule,
} from "@xianyu/domain";

const rule = (overrides: Partial<ContentRiskRule> = {}): ContentRiskRule => ({
  id: "rule-1",
  term: "测试禁词",
  severity: "BLOCK",
  category: "synthetic-test",
  suggestion: "删除测试文本",
  enabled: true,
  ...overrides,
});

describe("content risk scanner", () => {
  it("labels virtual-goods rules as verified copyright sources or explicit heuristics", () => {
    expect(DEFAULT_CONTENT_RISK_RULE_VERSION).toBe("2026-07-26.2");
    const virtualTerms = [
      "破解",
      "破解版",
      "绿色版",
      "免激活",
      "共享账号",
      "账号拼车",
      "代充值",
      "内部渠道",
      "官方授权",
      "官方合作",
      "正版授权",
      "原厂授权",
      "包过",
      "包会",
      "月入过万",
      "躺赚",
      "终身免费",
      "不限次数",
    ];
    const virtualRules = DEFAULT_CONTENT_RISK_RULES.filter((candidate) =>
      virtualTerms.includes(candidate.term),
    );

    expect(virtualRules).toHaveLength(virtualTerms.length);
    expect(
      virtualRules
        .filter((candidate) => ["破解", "破解版", "免激活"].includes(candidate.term))
        .every((candidate) => candidate.sourceId === "prc-copyright-law-article-53"),
    ).toBe(true);
    expect(
      virtualRules
        .filter((candidate) => !["破解", "破解版", "免激活"].includes(candidate.term))
        .every((candidate) => candidate.sourceId === "platform-listing-risk-heuristic"),
    ).toBe(true);
  });

  it("matches compatibility forms, case, spaces, and punctuation with source positions", () => {
    const text = "前缀 Ｔ-e S_t 词 后缀";
    const result = scanContentRisk(text, [rule({ term: "test词", severity: "WARN" })]);

    expect(result).toMatchObject({
      blocked: false,
      blockCount: 0,
      warningCount: 1,
      truncated: false,
    });
    expect(result.matches[0]).toMatchObject({
      term: "test词",
      severity: "WARN",
      start: 3,
      matchedText: "Ｔ-e S_t 词",
    });
    expect(text.slice(result.matches[0]!.start, result.matches[0]!.end)).toBe("Ｔ-e S_t 词");
  });

  it("reports BLOCK and WARN matches in source order and ignores disabled rules", () => {
    const result = scanContentRisk("测试禁词与提醒词", [
      rule(),
      rule({
        id: "rule-2",
        term: "提醒词",
        severity: "WARN",
        suggestion: null,
      }),
      rule({ id: "rule-3", term: "不存在", enabled: false }),
    ]);

    expect(result.blocked).toBe(true);
    expect(result.blockCount).toBe(1);
    expect(result.warningCount).toBe(1);
    expect(result.matches.map((match) => match.ruleId)).toEqual(["rule-1", "rule-2"]);
  });

  it("normalizes rule identity and rejects duplicate normalized terms", () => {
    expect(normalizeContentRiskTerm(" Ｔ-e_s t 词 ")).toBe("test词");
    expect(() =>
      scanContentRisk("test词", [rule({ term: "test词" }), rule({ term: "Ｔ E S T词" })]),
    ).toThrowError(ContentRiskValidationError);
  });

  it("bounds text and active rules", () => {
    expect(() => scanContentRisk("a".repeat(MAX_CONTENT_SCAN_CHARACTERS + 1), [])).toThrow(
      "不得超过",
    );
    expect(() =>
      scanContentRisk(
        "未命中",
        Array.from({ length: MAX_ACTIVE_CONTENT_RULES + 1 }, (_, index) =>
          rule({ id: `rule-${index}`, term: `合成词${index}` }),
        ),
      ),
    ).toThrow("启用规则不得超过");
  });
});
