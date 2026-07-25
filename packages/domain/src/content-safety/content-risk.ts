export const MAX_CONTENT_SCAN_CHARACTERS = 10_000;
export const MAX_ACTIVE_CONTENT_RULES = 500;
export const MAX_CONTENT_RISK_MATCHES = 200;

export type ContentRuleSeverity = "WARN" | "BLOCK";

export interface ContentRiskRule {
  id: string;
  term: string;
  severity: ContentRuleSeverity;
  category: string;
  suggestion?: string | null;
  enabled: boolean;
}

export interface ContentRiskMatch {
  ruleId: string;
  term: string;
  severity: ContentRuleSeverity;
  category: string;
  suggestion: string | null;
  start: number;
  end: number;
  matchedText: string;
}

export interface ContentRiskScanResult {
  blocked: boolean;
  blockCount: number;
  warningCount: number;
  truncated: boolean;
  matches: ContentRiskMatch[];
}

export class ContentRiskValidationError extends Error {
  constructor(
    message: string,
    public readonly code:
      "TEXT_TOO_LONG" | "TOO_MANY_RULES" | "INVALID_RULE_TERM" | "DUPLICATE_RULE_TERM",
  ) {
    super(message);
    this.name = "ContentRiskValidationError";
  }
}

interface NormalizedText {
  value: string;
  positions: Array<{ start: number; end: number }>;
}

const contentCharacter = /[\p{L}\p{N}]/u;

function normalizeWithPositions(source: string): NormalizedText {
  let value = "";
  const positions: NormalizedText["positions"] = [];
  let sourceOffset = 0;

  for (const sourceCharacter of source) {
    const start = sourceOffset;
    sourceOffset += sourceCharacter.length;

    for (const normalizedCharacter of sourceCharacter.normalize("NFKC").toLowerCase()) {
      if (!contentCharacter.test(normalizedCharacter)) continue;
      value += normalizedCharacter;
      positions.push({ start, end: sourceOffset });
    }
  }

  return { value, positions };
}

export function normalizeContentRiskTerm(term: string): string {
  return normalizeWithPositions(term.trim()).value;
}

export function scanContentRisk(
  text: string,
  rules: readonly ContentRiskRule[],
): ContentRiskScanResult {
  if (text.length > MAX_CONTENT_SCAN_CHARACTERS) {
    throw new ContentRiskValidationError(
      `扫描文本不得超过 ${MAX_CONTENT_SCAN_CHARACTERS} 个字符`,
      "TEXT_TOO_LONG",
    );
  }

  const activeRules = rules.filter((rule) => rule.enabled);
  if (activeRules.length > MAX_ACTIVE_CONTENT_RULES) {
    throw new ContentRiskValidationError(
      `启用规则不得超过 ${MAX_ACTIVE_CONTENT_RULES} 条`,
      "TOO_MANY_RULES",
    );
  }

  const normalizedText = normalizeWithPositions(text);
  const normalizedRuleTerms = new Set<string>();
  const matches: ContentRiskMatch[] = [];
  let truncated = false;

  for (const rule of activeRules) {
    const normalizedTerm = normalizeContentRiskTerm(rule.term);
    if (normalizedTerm.length < 2) {
      throw new ContentRiskValidationError("规则词归一化后至少需要 2 个字符", "INVALID_RULE_TERM");
    }
    if (normalizedRuleTerms.has(normalizedTerm)) {
      throw new ContentRiskValidationError("启用规则中存在归一化后的重复词", "DUPLICATE_RULE_TERM");
    }
    normalizedRuleTerms.add(normalizedTerm);

    let searchFrom = 0;
    while (searchFrom < normalizedText.value.length) {
      const matchAt = normalizedText.value.indexOf(normalizedTerm, searchFrom);
      if (matchAt === -1) break;

      const firstPosition = normalizedText.positions[matchAt];
      const lastPosition = normalizedText.positions[matchAt + normalizedTerm.length - 1];
      if (!firstPosition || !lastPosition) break;

      matches.push({
        ruleId: rule.id,
        term: rule.term,
        severity: rule.severity,
        category: rule.category,
        suggestion: rule.suggestion ?? null,
        start: firstPosition.start,
        end: lastPosition.end,
        matchedText: text.slice(firstPosition.start, lastPosition.end),
      });

      if (matches.length >= MAX_CONTENT_RISK_MATCHES) {
        truncated = true;
        break;
      }
      searchFrom = matchAt + normalizedTerm.length;
    }

    if (truncated) break;
  }

  matches.sort(
    (left, right) =>
      left.start - right.start ||
      (left.severity === right.severity ? 0 : left.severity === "BLOCK" ? -1 : 1),
  );
  const blockCount = matches.filter((match) => match.severity === "BLOCK").length;
  const warningCount = matches.length - blockCount;

  return {
    blocked: blockCount > 0,
    blockCount,
    warningCount,
    truncated,
    matches,
  };
}
