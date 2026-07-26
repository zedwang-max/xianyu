import { Converter } from "opencc-js";
import { pinyin } from "pinyin-pro";
import {
  normalizeContentRiskTerm,
  scanContentRisk,
  type ContentRiskLanguageAdapter,
  type ContentRiskRule,
} from "@xianyu/domain";

type OpenCcConverterFactory = (options: { from: string; to: string }) => (text: string) => string;

// opencc-js 1.4.1 ships declarations whose extensionless internal imports are
// not resolved by the repository's NodeNext lint program. Keep the boundary
// typed locally instead of allowing an error-typed value into domain code.
const createOpenCcConverter = Converter as unknown as OpenCcConverterFactory;
const toSimplifiedChinese = createOpenCcConverter({ from: "hk", to: "cn" });

export const localContentRiskLanguage: ContentRiskLanguageAdapter = {
  normalizeCharacter: (character) => toSimplifiedChinese(character),
  phoneticizeCharacter: (character) => pinyin(character, { toneType: "none", type: "array" })[0],
};

export function normalizeLocalContentRiskTerm(term: string): string {
  return normalizeContentRiskTerm(term, localContentRiskLanguage);
}

export function scanLocalContentRisk(text: string, rules: readonly ContentRiskRule[]) {
  return scanContentRisk(text, rules, localContentRiskLanguage);
}
