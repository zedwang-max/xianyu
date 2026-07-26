import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { hashPassword } from "../../apps/api/src/auth.js";
import { createDatabase } from "../../packages/db/src/index.js";

test("@real logs in through the UI, restores the cookie session, and logs out", async ({
  page,
}) => {
  const databaseUrl = process.env.DATABASE_URL;
  expect(databaseUrl, "DATABASE_URL must be set for the real browser flow").toBeTruthy();

  const database = createDatabase(databaseUrl!, 1);
  const userId = randomUUID();
  const workspaceId = randomUUID();
  const loginName = `browser.${randomUUID()}`;
  const password = ["browser", "password", "is", "long"].join("-");
  const passwordHash = await hashPassword(password);

  await database.sql`
    insert into users (id, login_name, password_hash, display_name)
    values (${userId}, ${loginName}, ${passwordHash}, 'Browser user')
  `;
  await database.sql`
    insert into workspaces (id, name, owner_user_id)
    values (${workspaceId}, 'Browser authentication workspace', ${userId})
  `;
  await database.sql`
    insert into workspace_memberships (workspace_id, user_id, role)
    values (${workspaceId}, ${userId}, 'OWNER')
  `;

  try {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "登录经营工作台" })).toBeVisible();
    await page.getByLabel("登录名").fill(loginName);
    await page.getByLabel("密码").fill(password);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.getByText("Browser authentication workspace")).toBeVisible();

    const cookies = await page.context().cookies();
    const sessionCookie = cookies.find((cookie) => cookie.name === "xianyu_session");
    expect(sessionCookie?.httpOnly).toBe(true);
    expect(
      await page.evaluate(() => window.localStorage.getItem("xianyu.sessionToken")),
    ).toBeNull();

    await page.reload();
    await expect(page.getByText("Browser authentication workspace")).toBeVisible();
    await page.getByRole("button", { name: "退出登录" }).click();
    await expect(page.getByRole("heading", { name: "登录经营工作台" })).toBeVisible();

    const activeSessions = await database.sql`
      select count(*)::int as count
      from auth_sessions
      where user_id = ${userId} and revoked_at is null
    `;
    expect(activeSessions[0]?.count).toBe(0);
  } finally {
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
