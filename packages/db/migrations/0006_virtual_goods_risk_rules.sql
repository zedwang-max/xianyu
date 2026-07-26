DO $$
BEGIN
  IF EXISTS (
    WITH seed("term") AS (
      VALUES
        ('破解'),
        ('破解版'),
        ('绿色版'),
        ('免激活'),
        ('共享账号'),
        ('账号拼车'),
        ('代充值'),
        ('内部渠道'),
        ('官方授权'),
        ('官方合作'),
        ('正版授权'),
        ('原厂授权'),
        ('包过'),
        ('包会'),
        ('月入过万'),
        ('躺赚'),
        ('终身免费'),
        ('不限次数')
    )
    SELECT 1
    FROM "workspaces" AS workspace
    WHERE (
      SELECT count(*)
      FROM "content_rules" AS active_rule
      WHERE
        active_rule."workspace_id" = workspace."id"
        AND active_rule."enabled" = true
    ) + (
      SELECT count(*)
      FROM seed
      LEFT JOIN "content_rules" AS existing_rule
        ON
          existing_rule."workspace_id" = workspace."id"
          AND existing_rule."normalized_term" = seed."term"
      WHERE
        existing_rule."id" IS NULL
        OR existing_rule."enabled" = false
    ) > 500
  ) THEN
    RAISE EXCEPTION
      'A workspace lacks capacity for the CODEX-08 virtual-goods rules; disable custom rules before migration';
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
    ('virtual-infringement-crack', '破解', 'BLOCK', '虚拟商品侵权风险', '停止导出，核验权利人许可与软件授权；无合法授权时删除该表述和相关内容。', 'prc-copyright-law-article-53'),
    ('virtual-infringement-cracked-version', '破解版', 'BLOCK', '虚拟商品侵权风险', '停止导出，核验复制、发行与信息网络传播授权；无法证明时删除。', 'prc-copyright-law-article-53'),
    ('virtual-infringement-portable-version', '绿色版', 'BLOCK', '虚拟商品侵权风险', '停止导出，人工核验软件来源、许可与完整性；无法证明合法来源时删除。', 'platform-listing-risk-heuristic'),
    ('virtual-infringement-activation-bypass', '免激活', 'BLOCK', '虚拟商品侵权风险', '停止导出，核验许可证与激活授权；不得提供规避授权机制的内容。', 'prc-copyright-law-article-53'),
    ('virtual-infringement-shared-account', '共享账号', 'BLOCK', '虚拟商品侵权风险', '停止导出，核验账号归属、服务条款和转授权资格；无法证明时删除。', 'platform-listing-risk-heuristic'),
    ('virtual-infringement-account-pooling', '账号拼车', 'BLOCK', '虚拟商品侵权风险', '停止导出，核验账号使用权、参与主体和服务授权；无法证明时删除。', 'platform-listing-risk-heuristic'),
    ('virtual-infringement-recharge-service', '代充值', 'BLOCK', '虚拟商品侵权风险', '停止导出，核验充值主体、资金来源和服务授权；无法证明合规时删除。', 'platform-listing-risk-heuristic'),
    ('virtual-claim-internal-channel', '内部渠道', 'WARN', '虚拟商品虚假宣传', '人工核验渠道凭证、授权主体和适用范围；无证据时改为客观来源描述。', 'platform-listing-risk-heuristic'),
    ('virtual-claim-official-authorization', '官方授权', 'WARN', '虚拟商品虚假宣传', '人工核验可展示的有效授权文件、授权主体和范围；无法证明时删除。', 'platform-listing-risk-heuristic'),
    ('virtual-claim-official-partnership', '官方合作', 'WARN', '虚拟商品虚假宣传', '人工核验合作协议、合作主体和有效期限；无法证明时删除。', 'platform-listing-risk-heuristic'),
    ('virtual-claim-genuine-license', '正版授权', 'WARN', '虚拟商品虚假宣传', '人工核验正版许可链路与可转授权范围；无法证明时删除。', 'platform-listing-risk-heuristic'),
    ('virtual-claim-manufacturer-authorization', '原厂授权', 'WARN', '虚拟商品虚假宣传', '人工核验原厂授权文件、授权对象和有效期；无法证明时删除。', 'platform-listing-risk-heuristic'),
    ('claim-guaranteed-pass', '包过', 'WARN', '夸大承诺', '人工核验适用条件和可验证依据；无法证明结果保证时删除。', 'platform-listing-risk-heuristic'),
    ('claim-guaranteed-learning', '包会', 'WARN', '夸大承诺', '人工核验学习目标、前置条件和服务边界；删除无法证明的结果保证。', 'platform-listing-risk-heuristic'),
    ('claim-monthly-income-ten-thousand', '月入过万', 'WARN', '夸大承诺', '人工核验收益样本、条件和风险提示；无充分依据时删除收益暗示。', 'platform-listing-risk-heuristic'),
    ('claim-passive-profit', '躺赚', 'WARN', '夸大承诺', '删除轻松获利暗示，改为可核验且说明投入、条件和风险的客观描述。', 'platform-listing-risk-heuristic'),
    ('claim-lifetime-free', '终身免费', 'WARN', '夸大承诺', '人工核验免费期限、服务范围和持续提供能力；无法承诺时明确期限。', 'platform-listing-risk-heuristic'),
    ('claim-unlimited-uses', '不限次数', 'WARN', '夸大承诺', '人工核验使用限制、资源上限和有效期限；补充真实边界或删除。', 'platform-listing-risk-heuristic')
) AS seed("seed_key", "term", "severity", "category", "suggestion", "source_id")
ON CONFLICT ("workspace_id", "normalized_term")
DO UPDATE SET
  "enabled" = true,
  "built_in" = true,
  "seed_key" = excluded."seed_key",
  "source_id" = excluded."source_id",
  "updated_at" = now();
