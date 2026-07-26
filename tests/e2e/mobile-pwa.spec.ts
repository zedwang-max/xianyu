import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { hashPassword } from "../../apps/api/src/auth.js";
import { createDatabase } from "../../packages/db/src/index.js";

test("exposes an installable manifest and an API-safe service worker", async ({ page }) => {
  const manifestResponse = await page.request.get("/manifest.webmanifest");
  expect(manifestResponse.ok()).toBe(true);
  const manifest = (await manifestResponse.json()) as {
    display: string;
    start_url: string;
    icons: Array<{ sizes: string; purpose: string }>;
    share_target?: { action: string; method: string };
  };
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toBe("/");
  expect(manifest.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sizes: "192x192", purpose: expect.stringContaining("maskable") }),
      expect.objectContaining({ sizes: "512x512", purpose: expect.stringContaining("maskable") }),
    ]),
  );
  expect(manifest.share_target).toEqual(
    expect.objectContaining({ action: "/share-target", method: "POST" }),
  );

  await page.goto("/");
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.ready.then(() => true)))
    .toBe(true);
  const serviceWorker = await (await page.request.get("/sw.js")).text();
  expect(serviceWorker).toContain('url.pathname.startsWith("/api/")');
  expect(serviceWorker).toContain('url.pathname.startsWith("/health/")');
  expect(serviceWorker).toContain('event.request.method !== "GET"');
});

test("shows an explicit offline state without hiding the rest of the application", async ({
  context,
  page,
}) => {
  await page.goto("/");
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByTestId("offline-banner")).toContainText("离线状态");
  await expect(page.getByRole("heading", { name: "登录经营工作台" })).toBeVisible();
  await context.setOffline(false);
});

test("@real receives shared text for explicit confirmation, escapes it, and stays usable at 360px", async ({
  page,
}) => {
  const databaseUrl = process.env.DATABASE_URL;
  expect(databaseUrl, "DATABASE_URL must be set for the real share-target flow").toBeTruthy();
  const database = createDatabase(databaseUrl!, 1);
  const userId = randomUUID();
  const workspaceId = randomUUID();
  const loginName = `pwa.${randomUUID()}`;
  const password = ["pwa", "password", "is", "long"].join("-");
  const passwordHash = await hashPassword(password);
  const unsafeText = '<img src=x onerror="window.__shareExecuted=true">需要人工确认';

  await database.sql`
    insert into users (id, login_name, password_hash, display_name)
    values (${userId}, ${loginName}, ${passwordHash}, 'PWA browser user')
  `;
  await database.sql`
    insert into workspaces (id, name, owner_user_id)
    values (${workspaceId}, 'PWA browser workspace', ${userId})
  `;
  await database.sql`
    insert into workspace_memberships (workspace_id, user_id, role)
    values (${workspaceId}, ${userId}, 'OWNER')
  `;

  try {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/");
    await page.getByLabel("登录名").fill(loginName);
    await page.getByLabel("密码").fill(password);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.getByText("PWA browser workspace")).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.ready.then(() => true)))
      .toBe(true);
    if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
      await page.reload();
      await expect(page.getByText("PWA browser workspace")).toBeVisible();
    }

    await page.evaluate((text) => {
      const form = document.createElement("form");
      form.method = "POST";
      form.action = "/share-target";
      const input = document.createElement("input");
      input.name = "text";
      input.value = text;
      form.append(input);
      document.body.append(form);
      form.submit();
    }, unsafeText);

    await expect(page).toHaveURL(/share_target=/);
    await expect(page.getByTestId("shared-content")).toHaveValue(unsafeText);
    const save = page.getByRole("button", { name: "确认并保存" });
    await expect(save).toBeDisabled();
    await page.getByLabel("选品线索").check();
    await expect(save).toBeEnabled();
    const idempotencyKey = new URL(page.url()).searchParams.get("share_target");
    expect(idempotencyKey).toBeTruthy();
    await save.click();
    await expect(page.getByText("已保存到移动收件箱。")).toBeVisible();
    await expect(page.getByText(unsafeText, { exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => (window as { __shareExecuted?: boolean }).__shareExecuted),
    ).not.toBe(true);
    expect(
      await database.sql`
        select count(*)::int as count
        from mobile_inbox_items
        where workspace_id = ${workspaceId} and idempotency_key = ${idempotencyKey}
      `,
    ).toEqual([expect.objectContaining({ count: 1 })]);
    expect(
      await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        content: document.documentElement.scrollWidth,
      })),
    ).toEqual({ viewport: 360, content: 360 });
  } finally {
    await database.sql`delete from mobile_inbox_items where workspace_id = ${workspaceId}`;
    await database.sql`delete from auth_sessions where user_id = ${userId}`;
    await database.sql`
      delete from workspace_memberships
      where workspace_id = ${workspaceId} and user_id = ${userId}
    `;
    await database.sql`delete from workspaces where id = ${workspaceId}`;
    await database.sql`delete from users where id = ${userId}`;
    await database.sql.end();
  }
});
