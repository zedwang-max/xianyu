import { expect, test } from "@playwright/test";

test("shows the safety foundation and service status", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /把商品经营整理好/ })).toBeVisible();
  await expect(page.getByText("默认拒绝")).toBeVisible();
  await expect(page.getByText("人工确认")).toBeVisible();
});
