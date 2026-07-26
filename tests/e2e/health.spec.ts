import { expect, test } from "@playwright/test";

test("shows the safety foundation and service status", async ({ page }) => {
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
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /把商品经营整理好/ })).toBeVisible();
  await expect(page.getByText("默认拒绝")).toBeVisible();
  await expect(page.getByText("人工确认")).toBeVisible();
});
