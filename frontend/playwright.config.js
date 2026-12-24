import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests',
  timeout: 90_000,
  workers: 2,
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1360, height: 820 },
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {},
  },
  webServer: { command: 'node tests/serve.mjs', port: 4173, reuseExistingServer: true },
});
