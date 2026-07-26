import { expect, test } from "@playwright/test";
import { createDatabase } from "../../packages/db/src/index.js";

test("@real persists and processes a CSV before the UI shows completion", async ({ page }) => {
  const databaseUrl = process.env.DATABASE_URL;
  const redisUrl = process.env.REDIS_URL;
  expect(databaseUrl, "DATABASE_URL must be set for the real browser flow").toBeTruthy();
  expect(redisUrl, "REDIS_URL must be set for the real browser flow").toBeTruthy();

  const unique = Date.now().toString();
  const uploadResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/imports/catalog") && response.request().method() === "POST",
  );

  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles({
    name: `real-catalog-${unique}.csv`,
    mimeType: "text/csv",
    buffer: Buffer.from(
      [
        "product_sku,title,variant_sku,variant_name,price,stock",
        `REAL-P-${unique},Real integration product,REAL-V-${unique}-1,Default,12.50,3`,
        `REAL-P-${unique},Real integration product,REAL-V-${unique}-2,Large,14.50,2`,
      ].join("\n"),
    ),
  });
  await page.locator(".upload-row button.primary").click();

  const response = await uploadResponse;
  expect(response.status()).toBe(202);
  const created = (await response.json()) as { id: string; jobRunId: string };

  const progress = page.locator(".import-progress");
  await expect(progress).toContainText("COMPLETED", { timeout: 20_000 });
  await expect(progress.locator(".success")).toContainText("2");
  await expect(progress.locator(".failure")).toContainText("0");

  const database = createDatabase(databaseUrl!, 1);
  try {
    const [job] =
      await database.sql`select status, processed_items, total_items from job_runs where id = ${created.jobRunId}`;
    expect(job?.status).toBe("COMPLETED");
    expect(job?.processed_items).toBe(2);
    expect(job?.total_items).toBe(2);
  } finally {
    await database.sql.end();
  }
});
