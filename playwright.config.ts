import { defineConfig } from "@playwright/test";

const isCi = Boolean(process.env.CI);
const reuseExistingServer = !isCi && process.env.PLAYWRIGHT_REUSE_EXISTING_SERVER === "true";

export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: "test-results",
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 2 : 0,
  workers: isCi ? 1 : undefined,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: isCi ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://127.0.0.1:5173",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
  },
  webServer: [
    {
      command: "corepack pnpm --filter @xianyu/api start",
      url: "http://127.0.0.1:3000/health/live",
      reuseExistingServer,
      timeout: 120_000,
    },
    {
      command: "corepack pnpm --filter @xianyu/worker start",
      url: "http://127.0.0.1:3000/health/ready",
      reuseExistingServer,
      timeout: 120_000,
    },
    {
      command: "corepack pnpm --filter @xianyu/web exec vite preview --host 127.0.0.1 --port 5173",
      url: "http://127.0.0.1:5173",
      reuseExistingServer,
      timeout: 120_000,
    },
  ],
});
