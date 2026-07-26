export const MAX_CONTENT_SCAN_CHARACTERS = 10_000;
export const MAX_ACTIVE_CONTENT_RULES = 500;
export const MAX_CONTENT_RISK_MATCHES = 200;

export type ContentRuleSeverity = "WARN" | "BLOCK";
export type ContentRiskMatchMode = "EXACT" | "HOMOPHONE";

export interface ContentRiskRule {
  id: string;
  term: string;
  severity: ContentRuleSeverity;
  category: string;
  suggestion?: string | null;
  enabled: boolean;
  builtIn?: boolean;
  sourceId?: string | null;
}

export interface ContentRiskMatch {
  ruleId: string;
  term: string;
  severity: ContentRuleSeverity;
  category: string;
  suggestion: string | null;
  matchMode: ContentRiskMatchMode;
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

export interface ContentRiskLanguageAdapter {
  normalizeCharacter?: (character: string) => string;
  phoneticizeCharacter?: (character: string) => string | undefined;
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

interface PositionedValue {
  value: string;
  positions: Array<{ start: number; end: number }>;
}

interface PositionedTokens {
  tokens: string[];
  positions: Array<{ start: number; end: number }>;
}

const contentCharacter = /[\p{L}\p{N}]/u;
const hanCharacter = /\p{Script=Han}/u;
const asciiWord = /^[a-z0-9]+$/;
const asciiWordCharacter = /[a-z0-9]/i;

function normalizeWithPositions(
  source: string,
  language: ContentRiskLanguageAdapter,
): PositionedValue {
  let value = "";
  const positions: PositionedValue["positions"] = [];
  let sourceOffset = 0;

  for (const sourceCharacter of source) {
    const start = sourceOffset;
    sourceOffset += sourceCharacter.length;
    const languageNormalized = language.normalizeCharacter?.(sourceCharacter) ?? sourceCharacter;

    for (const normalizedCharacter of languageNormalized.normalize("NFKC").toLowerCase()) {
      if (!contentCharacter.test(normalizedCharacter)) continue;
      value += normalizedCharacter;
      positions.push({ start, end: sourceOffset });
    }
  }

  return { value, positions };
}

function phoneticizeWithPositions(
  source: string,
  language: ContentRiskLanguageAdapter,
): PositionedTokens {
  const tokens: string[] = [];
  const positions: PositionedTokens["positions"] = [];
  let sourceOffset = 0;

  for (const sourceCharacter of source) {
    const start = sourceOffset;
    sourceOffset += sourceCharacter.length;
    const languageNormalized = language.normalizeCharacter?.(sourceCharacter) ?? sourceCharacter;
    for (const normalizedCharacter of languageNormalized) {
      if (!hanCharacter.test(normalizedCharacter)) continue;
      const token = language
        .phoneticizeCharacter?.(normalizedCharacter)
        ?.toLowerCase()
        .replace(/[^a-z]/g, "");
      if (!token) continue;
      tokens.push(token);
      positions.push({ start, end: sourceOffset });
    }
  }

  return { tokens, positions };
}

function isWholeAsciiWord(
  source: string,
  normalizedTerm: string,
  firstPosition: { start: number },
  lastPosition: { end: number },
) {
  if (!asciiWord.test(normalizedTerm)) return true;
  const previous = source.slice(0, firstPosition.start).at(-1);
  const next = source.slice(lastPosition.end)[0];
  return (
    (!previous || !asciiWordCharacter.test(previous)) && (!next || !asciiWordCharacter.test(next))
  );
}

function findTokenSequence(tokens: readonly string[], term: readonly string[], from: number) {
  for (let index = from; index <= tokens.length - term.length; index += 1) {
    if (term.every((token, offset) => tokens[index + offset] === token)) return index;
  }
  return -1;
}

export function normalizeContentRiskTerm(
  term: string,
  language: ContentRiskLanguageAdapter = {},
): string {
  return normalizeWithPositions(term.trim(), language).value;
}

export function scanContentRisk(
  text: string,
  rules: readonly ContentRiskRule[],
  language: ContentRiskLanguageAdapter = {},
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

  const normalizedText = normalizeWithPositions(text, language);
  const phoneticText = language.phoneticizeCharacter
    ? phoneticizeWithPositions(text, language)
    : undefined;
  const normalizedRuleTerms = new Set<string>();
  const matchKeys = new Set<string>();
  const matches: ContentRiskMatch[] = [];
  let truncated = false;

  const addMatch = (
    rule: ContentRiskRule,
    mode: ContentRiskMatchMode,
    firstPosition: { start: number },
    lastPosition: { end: number },
  ) => {
    const key = `${rule.id}:${firstPosition.start}:${lastPosition.end}`;
    if (matchKeys.has(key)) return;
    matchKeys.add(key);
    matches.push({
      ruleId: rule.id,
      term: rule.term,
      severity: rule.severity,
      category: rule.category,
      suggestion: rule.suggestion ?? null,
      matchMode: mode,
      start: firstPosition.start,
      end: lastPosition.end,
      matchedText: text.slice(firstPosition.start, lastPosition.end),
    });
    if (matches.length >= MAX_CONTENT_RISK_MATCHES) truncated = true;
  };

  for (const rule of activeRules) {
    const normalizedTerm = normalizeContentRiskTerm(rule.term, language);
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

      if (isWholeAsciiWord(text, normalizedTerm, firstPosition, lastPosition)) {
        addMatch(rule, "EXACT", firstPosition, lastPosition);
        if (truncated) break;
      }
      searchFrom = matchAt + normalizedTerm.length;
    }
    if (truncated) break;

    if (phoneticText && hanCharacter.test(rule.term)) {
      const phoneticRule = phoneticizeWithPositions(rule.term, language).tokens;
      if (phoneticRule.length >= 2) {
        let tokenFrom = 0;
        while (tokenFrom <= phoneticText.tokens.length - phoneticRule.length) {
          const matchAt = findTokenSequence(phoneticText.tokens, phoneticRule, tokenFrom);
          if (matchAt === -1) break;
          const firstPosition = phoneticText.positions[matchAt];
          const lastPosition = phoneticText.positions[matchAt + phoneticRule.length - 1];
          if (!firstPosition || !lastPosition) break;
          addMatch(rule, "HOMOPHONE", firstPosition, lastPosition);
          if (truncated) break;
          tokenFrom = matchAt + phoneticRule.length;
        }
      }
    }
    if (truncated) break;
  }

  matches.sort(
    (left, right) =>
      left.start - right.start ||
      (left.severity === right.severity ? 0 : left.severity === "BLOCK" ? -1 : 1),
  );
  const blockCount = matches.filter((match) => match.severity === "BLOCK").length;
  return {
    blocked: blockCount > 0,
    blockCount,
    warningCount: matches.length - blockCount,
    truncated,
    matches,
  };
}
