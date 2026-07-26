import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("CI truth contract", () => {
  it("uses one database variable and forbids silent integration skips", async () => {
    const files = await Promise.all([
      readFile(".github/workflows/ci.yml", "utf8"),
      readFile("tests/integration/catalog-csv-import.test.ts", "utf8"),
      readFile("tests/integration/content-risk-detection.test.ts", "utf8"),
      readFile("tests/integration/infrastructure-readiness.test.ts", "utf8"),
    ]);
    const source = files.join("\n");

    expect(source).not.toContain("INTEGRATION_DATABASE_URL");
    expect(source).not.toMatch(/\b(?:describe|it|test)\.skip\b/);
    expect(source).toContain("DATABASE_URL");
    expect(source).toContain("REDIS_URL");
  });

  it("keeps migration, required integration, and Playwright jobs blocking CI", async () => {
    const ci = await readFile(".github/workflows/ci.yml", "utf8");

    expect(ci).toMatch(/^\s{2}migration:$/m);
    expect(ci).toMatch(/^\s{2}integration:$/m);
    expect(ci).toMatch(/^\s{2}playwright:$/m);
    expect(ci).toContain("corepack pnpm test:integration:required");
    expect(ci).toContain("corepack pnpm exec playwright install --with-deps chromium");
    expect(ci).toContain("corepack pnpm test:e2e");
    expect(ci).toContain("actions/upload-artifact@v4");
  });

  it("waits for readiness and retains CI failure artifacts", async () => {
    const config = await readFile("playwright.config.ts", "utf8");

    expect(config).toContain('command: "corepack pnpm --filter @xianyu/worker start"');
    expect(config).toContain('url: "http://127.0.0.1:3000/health/ready"');
    expect(config).toContain("retries: isCi ? 2 : 0");
    expect(config).toContain('trace: "on-first-retry"');
    expect(config).toContain('screenshot: "only-on-failure"');
    expect(config).toContain("timeout: 30_000");
  });
});
