import { expect, test } from "@playwright/test";

test("creates a workspace rule, scans text, and shows a blocking result", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("xianyu.workspaceId", "local-workspace");
  });
  await page.route("**/api/auth/session", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        user: { id: "mock-user" },
        workspace: { id: "local-workspace", role: "OWNER" },
        workspaces: [{ id: "local-workspace", name: "Mock workspace", role: "OWNER" }],
      }),
    });
  });
  const createdRule = {
    id: "33333333-3333-4333-8333-333333333333",
    workspaceId: "local-workspace",
    term: "测试禁词",
    normalizedTerm: "测试禁词",
    severity: "BLOCK",
    category: "合成测试",
    suggestion: "删除测试文本",
    enabled: true,
  };

  await page.route("**/api/content-rules", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ rules: [] }),
      });
      return;
    }
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify(createdRule),
    });
  });
  await page.route("**/api/content-risk/scan", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "44444444-4444-4444-8444-444444444444",
        contentHash: "a".repeat(64),
        blocked: true,
        blockCount: 1,
        warningCount: 0,
        truncated: false,
        matches: [
          {
            ruleId: createdRule.id,
            term: createdRule.term,
            severity: "BLOCK",
            category: createdRule.category,
            suggestion: createdRule.suggestion,
            matchMode: "HOMOPHONE",
            start: 2,
            end: 8,
            matchedText: "测 试-禁词",
          },
        ],
      }),
    });
  });

  await page.goto("/");
  await page.getByLabel("规则词").fill("测试禁词");
  await page.getByLabel("分类").fill("合成测试");
  await page.getByLabel("修改建议").fill("删除测试文本");
  await page.getByRole("button", { name: "添加规则" }).click();
  await expect(page.getByLabel("内容规则").getByText("测试禁词")).toBeVisible();

  await page.getByLabel("待检测文本").fill("包含测 试-禁词的文案");
  await page.getByRole("button", { name: "检测内容风险" }).click();
  const result = page.locator(".scan-result");
  await expect(result.getByText("存在 1 个阻断项")).toBeVisible();
  await expect(result.getByText("测 试-禁词", { exact: true })).toBeVisible();
  await expect(result.getByText(/同音疑似规避/)).toBeVisible();
  await expect(result.getByText("删除测试文本")).toBeVisible();
});
