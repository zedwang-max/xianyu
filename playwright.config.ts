import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    baseURL: "http://127.0.0.1:5173",
    trace: "on-first-retry",
  },
  webServer: [
    {
      command: "pnpm --filter @xianyu/api dev",
      url: "http://127.0.0.1:3000/health/live",
      reuseExistingServer: true,
    },
    {
      command: "pnpm --filter @xianyu/web dev --host 127.0.0.1",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: true,
    },
  ],
});
