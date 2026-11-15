import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './e2e', fullyParallel: false, workers: 1, timeout: 60000,
  use: { baseURL: 'http://localhost:3000', ...devices['iPhone 13'], defaultBrowserType: 'chromium', trace: 'retain-on-failure', actionTimeout: 10000 },
  webServer: { command: 'npm run dev', url: 'http://localhost:3000', reuseExistingServer: true, timeout: 120000 }
});
