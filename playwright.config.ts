import { defineConfig } from "@playwright/test";

/**
 * E2E smoke tests run against a production build served locally, hitting the
 * real Binance streams — a live-data smoke test, deliberately. The webServer
 * command builds first so CI and local runs are always testing current code.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  // Live-stream tests share one server; a retry absorbs transient network flakes.
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL: "http://localhost:3100",
  },
  webServer: {
    command: "npm run build && npm run start -- --port 3100",
    url: "http://localhost:3100",
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
