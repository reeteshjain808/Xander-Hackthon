import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests against the running app (API on :5180, Angular on :4200).
 * Uses the locally installed Microsoft Edge so no browser download is required.
 * Start both servers first, or let Playwright start them (reuseExistingServer).
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'e2e-report' }]],
  use: {
    baseURL: 'http://localhost:4200',
    channel: process.env['PW_CHANNEL'] ?? 'msedge',
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    // App tests run with the session saved by the setup project (a real sign-in against the API).
    { name: 'app', testMatch: /app\.spec\.ts/, dependencies: ['setup'], use: { storageState: 'e2e/.auth/demo-user.json' } },
    // Login tests start signed out.
    { name: 'login', testMatch: /login\.spec\.ts/ },
  ],
  webServer: [
    {
      command: 'dotnet run --project ../backend/ReportingDashboard.API --launch-profile http',
      url: 'http://localhost:5180/api/health',
      reuseExistingServer: true,
      timeout: 180_000,
    },
    {
      command: 'npm start',
      url: 'http://localhost:4200',
      reuseExistingServer: true,
      timeout: 180_000,
    },
  ],
});
