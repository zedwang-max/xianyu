import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createDatabase } from "../../packages/db/src/index.js";
import { hashOpaqueSecret } from "../../apps/api/src/auth.js";

test("@real persists and processes a CSV before the UI shows completion", async ({ page }) => {
  const databaseUrl = process.env.DATABASE_URL;
  const redisUrl = process.env.REDIS_URL;
  expect(databaseUrl, "DATABASE_URL must be set for the real browser flow").toBeTruthy();
  expect(redisUrl, "REDIS_URL must be set for the real browser flow").toBeTruthy();

  const unique = Date.now().toString();
  const userId = `e2e-user-${randomUUID()}`;
  const workspaceId = `e2e-workspace-${randomUUID()}`;
  const sessionToken = `synthetic-e2e-session-${randomUUID()}`;
  const tokenHash = hashOpaqueSecret(sessionToken);
  const productSku = `REAL-P-${unique}`;
  const database = createDatabase(databaseUrl!, 1);
  let created: { id: string; jobRunId: string } | undefined;
  await database.sql`
    insert into users (id, display_name)
    values (${userId}, 'Synthetic E2E user')
  `;
  await database.sql`
    insert into workspaces (id, name, owner_user_id)
    values (${workspaceId}, 'Synthetic E2E workspace', ${userId})
  `;
  await database.sql`
    insert into workspace_memberships (workspace_id, user_id, role)
    values (${workspaceId}, ${userId}, 'OWNER')
  `;
  await database.sql`
    insert into auth_sessions (user_id, token_hash, expires_at)
    values (${userId}, ${tokenHash}, now() + interval '1 hour')
  `;
  await page.context().addCookies([
    {
      name: "xianyu_session",
      value: sessionToken,
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  await page.addInitScript((workspace) => {
    window.localStorage.setItem("xianyu.workspaceId", workspace);
    window.localStorage.removeItem("xianyu.sessionToken");
  }, workspaceId);
  const uploadResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/imports/catalog") && response.request().method() === "POST",
  );

  try {
    await page.goto("/");
    await page.locator('input[type="file"]').setInputFiles({
      name: `real-catalog-${unique}.csv`,
      mimeType: "text/csv",
      buffer: Buffer.from(
        [
          "product_sku,title,variant_sku,variant_name,price,stock",
          `${productSku},Real integration product,REAL-V-${unique}-1,Default,12.50,3`,
          `${productSku},Real integration product,REAL-V-${unique}-2,Large,14.50,2`,
        ].join("\n"),
      ),
    });
    await page.locator(".upload-row button.primary").click();

    const response = await uploadResponse;
    expect(response.status()).toBe(202);
    created = (await response.json()) as { id: string; jobRunId: string };

    const progress = page.locator(".import-progress");
    await expect(progress).toContainText("COMPLETED", { timeout: 20_000 });
    await expect(progress.locator(".success")).toContainText("2");
    await expect(progress.locator(".failure")).toContainText("0");

    const [job] =
      await database.sql`select status, processed_items, total_items from job_runs where id = ${created.jobRunId}`;
    expect(job?.status).toBe("COMPLETED");
    expect(job?.processed_items).toBe(2);
    expect(job?.total_items).toBe(2);
  } finally {
    await database.sql`delete from audit_events where workspace_id = ${workspaceId}`;
    await database.sql`delete from product_variants where workspace_id = ${workspaceId}`;
    await database.sql`delete from products where workspace_id = ${workspaceId}`;
    await database.sql`delete from job_runs where workspace_id = ${workspaceId}`;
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
