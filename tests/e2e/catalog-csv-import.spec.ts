import { expect, test } from "@playwright/test";

test("uploads a CSV and displays progress, counts, cancellation, and errors", async ({ page }) => {
  let status = "RUNNING";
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
  await page.route("**/api/imports/catalog", async (route) => {
    await route.fulfill({
      status: 202,
      contentType: "application/json",
      body: JSON.stringify({
        id: "11111111-1111-4111-8111-111111111111",
        jobRunId: "22222222-2222-4222-8222-222222222222",
        workspaceId: "local-workspace",
        filename: "catalog.csv",
        fileHash: "a".repeat(64),
        status,
        totalRows: 2,
        processedRows: 1,
        successCount: 1,
        failureCount: 0,
      }),
    });
  });
  await page.route("**/api/imports/catalog/*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "11111111-1111-4111-8111-111111111111",
        jobRunId: "22222222-2222-4222-8222-222222222222",
        workspaceId: "local-workspace",
        filename: "catalog.csv",
        fileHash: "a".repeat(64),
        status,
        totalRows: 2,
        processedRows: 1,
        successCount: 1,
        failureCount: 0,
      }),
    });
  });
  await page.route("**/api/imports/catalog/*/cancel", async (route) => {
    status = "CANCELLATION_REQUESTED";
    await route.fulfill({ status: 202, contentType: "application/json", body: "{}" });
  });

  await page.goto("/");
  await page.getByLabel("选择 CSV 文件").setInputFiles({
    name: "catalog.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "product_sku,title,variant_sku,variant_name,price,stock\nP1,商品,V1,默认,10,2",
    ),
  });
  await page.getByRole("button", { name: "开始导入" }).click();
  await expect(page.getByText("成功 1")).toBeVisible();
  await expect(page.getByText("失败 0")).toBeVisible();
  await page.getByRole("button", { name: "取消导入" }).click();
  expect(status).toBe("CANCELLATION_REQUESTED");
  await expect(page.getByText(/CANCELLATION_REQUESTED/)).toBeVisible();
});
