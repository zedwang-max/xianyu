import type { ContentRuleSeverity } from "./content-risk.js";

export const DEFAULT_CONTENT_RISK_RULE_VERSION = "2026-07-26.1";

export interface DefaultContentRiskRule {
  key: string;
  term: string;
  severity: ContentRuleSeverity;
  category: string;
  suggestion: string;
  sourceId: string;
}

export const DEFAULT_CONTENT_RISK_RULES = [
  {
    key: "restricted-firearms",
    term: "枪支",
    severity: "BLOCK",
    category: "禁限售品类提示",
    suggestion: "停止导出并人工核对适用法律和平台现行规则。",
    sourceId: "samr-network-transaction-measures-article-11",
  },
  {
    key: "restricted-ammunition",
    term: "弹药",
    severity: "BLOCK",
    category: "禁限售品类提示",
    suggestion: "停止导出并人工核对适用法律和平台现行规则。",
    sourceId: "samr-network-transaction-measures-article-11",
  },
  {
    key: "restricted-narcotics",
    term: "毒品",
    severity: "BLOCK",
    category: "禁限售品类提示",
    suggestion: "停止导出并人工核对适用法律和平台现行规则。",
    sourceId: "samr-network-transaction-measures-article-11",
  },
  {
    key: "restricted-controlled-knives",
    term: "管制刀具",
    severity: "BLOCK",
    category: "禁限售品类提示",
    suggestion: "停止导出并人工核对适用法律和平台现行规则。",
    sourceId: "samr-network-transaction-measures-article-11",
  },
  {
    key: "restricted-wildlife-products",
    term: "野生动物制品",
    severity: "BLOCK",
    category: "禁限售品类提示",
    suggestion: "停止导出并人工核对适用法律和平台现行规则。",
    sourceId: "samr-network-transaction-measures-article-11",
  },
  {
    key: "advertising-national-level",
    term: "国家级",
    severity: "WARN",
    category: "广告法绝对化用语",
    suggestion: "结合完整语境人工复核，并保留可验证的依据。",
    sourceId: "prc-advertising-law-article-9",
  },
  {
    key: "advertising-highest-level",
    term: "最高级",
    severity: "WARN",
    category: "广告法绝对化用语",
    suggestion: "结合完整语境人工复核，并保留可验证的依据。",
    sourceId: "prc-advertising-law-article-9",
  },
  {
    key: "advertising-best",
    term: "最佳",
    severity: "WARN",
    category: "广告法绝对化用语",
    suggestion: "结合完整语境人工复核，并保留可验证的依据。",
    sourceId: "prc-advertising-law-article-9",
  },
  {
    key: "advertising-first-brand",
    term: "第一品牌",
    severity: "WARN",
    category: "广告法绝对化用语",
    suggestion: "结合完整语境人工复核，并保留可验证的依据。",
    sourceId: "prc-advertising-law-article-9",
  },
  {
    key: "advertising-top-grade",
    term: "顶级",
    severity: "WARN",
    category: "广告法绝对化用语",
    suggestion: "结合完整语境人工复核，并保留可验证的依据。",
    sourceId: "prc-advertising-law-article-9",
  },
  {
    key: "privacy-identity-number",
    term: "身份证号",
    severity: "BLOCK",
    category: "隐私信息",
    suggestion: "删除个人身份信息，仅保留完成商品说明所必需的内容。",
    sourceId: "prc-personal-information-protection-law-article-28",
  },
  {
    key: "privacy-bank-card",
    term: "银行卡号",
    severity: "BLOCK",
    category: "隐私信息",
    suggestion: "删除金融账户信息，仅保留完成商品说明所必需的内容。",
    sourceId: "prc-personal-information-protection-law-article-28",
  },
  {
    key: "privacy-phone-number",
    term: "手机号码",
    severity: "BLOCK",
    category: "隐私信息",
    suggestion: "删除个人联系方式，避免在商品文案中公开个人信息。",
    sourceId: "prc-personal-information-protection-law-article-28",
  },
  {
    key: "privacy-home-address",
    term: "家庭住址",
    severity: "BLOCK",
    category: "隐私信息",
    suggestion: "删除个人地址，避免在商品文案中公开个人信息。",
    sourceId: "prc-personal-information-protection-law-article-28",
  },
  {
    key: "claim-guaranteed-effective",
    term: "百分百有效",
    severity: "WARN",
    category: "夸大承诺",
    suggestion: "删除无法充分证明的保证性表述，改为可核验的客观描述。",
    sourceId: "prc-advertising-law-articles-4-and-28",
  },
  {
    key: "claim-absolutely-safe",
    term: "绝对安全",
    severity: "WARN",
    category: "夸大承诺",
    suggestion: "删除无法充分证明的保证性表述，补充必要限制条件。",
    sourceId: "prc-advertising-law-articles-4-and-28",
  },
  {
    key: "claim-permanently-effective",
    term: "永久有效",
    severity: "WARN",
    category: "夸大承诺",
    suggestion: "明确期限和适用条件，避免无法证明的永久性承诺。",
    sourceId: "prc-advertising-law-articles-4-and-28",
  },
  {
    key: "claim-guaranteed-profit",
    term: "保证赚钱",
    severity: "WARN",
    category: "夸大承诺",
    suggestion: "删除收益保证，改为可核验且带适用条件的客观信息。",
    sourceId: "prc-advertising-law-articles-4-and-28",
  },
  {
    key: "claim-no-side-effects",
    term: "无任何副作用",
    severity: "WARN",
    category: "夸大承诺",
    suggestion: "删除无法充分证明的绝对化健康承诺。",
    sourceId: "prc-advertising-law-articles-4-and-28",
  },
] as const satisfies readonly DefaultContentRiskRule[];
