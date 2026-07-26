ALTER TABLE "content_rules"
  ADD COLUMN "built_in" boolean NOT NULL DEFAULT false,
  ADD COLUMN "seed_key" text,
  ADD COLUMN "source_id" text,
  ADD CONSTRAINT "content_rule_builtin_metadata_check"
    CHECK (
      NOT "built_in"
      OR ("seed_key" IS NOT NULL AND "source_id" IS NOT NULL)
    );

CREATE UNIQUE INDEX "content_rule_workspace_seed_unique"
  ON "content_rules" ("workspace_id", "seed_key");

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "content_rules"
    WHERE "enabled" = true
    GROUP BY "workspace_id"
    HAVING count(*) > 481
  ) THEN
    RAISE EXCEPTION
      'A workspace has more than 481 active content rules; disable custom rules before CODEX-08 migration';
  END IF;
END $$;

INSERT INTO "content_rules" (
  "workspace_id",
  "term",
  "normalized_term",
  "severity",
  "category",
  "suggestion",
  "enabled",
  "built_in",
  "seed_key",
  "source_id"
)
SELECT
  workspace."id",
  seed."term",
  seed."term",
  seed."severity"::content_rule_severity,
  seed."category",
  seed."suggestion",
  true,
  true,
  seed."seed_key",
  seed."source_id"
FROM "workspaces" AS workspace
CROSS JOIN (
  VALUES
    ('restricted-firearms', '枪支', 'BLOCK', '禁限售品类提示', '停止导出并人工核对适用法律和平台现行规则。', 'samr-network-transaction-measures-article-11'),
    ('restricted-ammunition', '弹药', 'BLOCK', '禁限售品类提示', '停止导出并人工核对适用法律和平台现行规则。', 'samr-network-transaction-measures-article-11'),
    ('restricted-narcotics', '毒品', 'BLOCK', '禁限售品类提示', '停止导出并人工核对适用法律和平台现行规则。', 'samr-network-transaction-measures-article-11'),
    ('restricted-controlled-knives', '管制刀具', 'BLOCK', '禁限售品类提示', '停止导出并人工核对适用法律和平台现行规则。', 'samr-network-transaction-measures-article-11'),
    ('restricted-wildlife-products', '野生动物制品', 'BLOCK', '禁限售品类提示', '停止导出并人工核对适用法律和平台现行规则。', 'samr-network-transaction-measures-article-11'),
    ('advertising-national-level', '国家级', 'WARN', '广告法绝对化用语', '结合完整语境人工复核，并保留可验证的依据。', 'prc-advertising-law-article-9'),
    ('advertising-highest-level', '最高级', 'WARN', '广告法绝对化用语', '结合完整语境人工复核，并保留可验证的依据。', 'prc-advertising-law-article-9'),
    ('advertising-best', '最佳', 'WARN', '广告法绝对化用语', '结合完整语境人工复核，并保留可验证的依据。', 'prc-advertising-law-article-9'),
    ('advertising-first-brand', '第一品牌', 'WARN', '广告法绝对化用语', '结合完整语境人工复核，并保留可验证的依据。', 'prc-advertising-law-article-9'),
    ('advertising-top-grade', '顶级', 'WARN', '广告法绝对化用语', '结合完整语境人工复核，并保留可验证的依据。', 'prc-advertising-law-article-9'),
    ('privacy-identity-number', '身份证号', 'BLOCK', '隐私信息', '删除个人身份信息，仅保留完成商品说明所必需的内容。', 'prc-personal-information-protection-law-article-28'),
    ('privacy-bank-card', '银行卡号', 'BLOCK', '隐私信息', '删除金融账户信息，仅保留完成商品说明所必需的内容。', 'prc-personal-information-protection-law-article-28'),
    ('privacy-phone-number', '手机号码', 'BLOCK', '隐私信息', '删除个人联系方式，避免在商品文案中公开个人信息。', 'prc-personal-information-protection-law-article-28'),
    ('privacy-home-address', '家庭住址', 'BLOCK', '隐私信息', '删除个人地址，避免在商品文案中公开个人信息。', 'prc-personal-information-protection-law-article-28'),
    ('claim-guaranteed-effective', '百分百有效', 'WARN', '夸大承诺', '删除无法充分证明的保证性表述，改为可核验的客观描述。', 'prc-advertising-law-articles-4-and-28'),
    ('claim-absolutely-safe', '绝对安全', 'WARN', '夸大承诺', '删除无法充分证明的保证性表述，补充必要限制条件。', 'prc-advertising-law-articles-4-and-28'),
    ('claim-permanently-effective', '永久有效', 'WARN', '夸大承诺', '明确期限和适用条件，避免无法证明的永久性承诺。', 'prc-advertising-law-articles-4-and-28'),
    ('claim-guaranteed-profit', '保证赚钱', 'WARN', '夸大承诺', '删除收益保证，改为可核验且带适用条件的客观信息。', 'prc-advertising-law-articles-4-and-28'),
    ('claim-no-side-effects', '无任何副作用', 'WARN', '夸大承诺', '删除无法充分证明的绝对化健康承诺。', 'prc-advertising-law-articles-4-and-28')
) AS seed("seed_key", "term", "severity", "category", "suggestion", "source_id")
ON CONFLICT ("workspace_id", "normalized_term")
DO UPDATE SET
  "enabled" = true,
  "built_in" = true,
  "seed_key" = excluded."seed_key",
  "source_id" = excluded."source_id",
  "updated_at" = now();
