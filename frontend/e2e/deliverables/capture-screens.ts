/**
 * Captures real screenshots of the running application and the live figures used in the presentation charts.
 * Usage: npx tsx e2e/deliverables/capture-screens.ts <baseUrl> <outDir>
 *   e.g. npx tsx e2e/deliverables/capture-screens.ts http://localhost:5200/Reportinsights ../Project_Deliverables/screenshots
 */
import { chromium, Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { demoPassword } from '../auth-helpers';

const base = (process.argv[2] ?? 'http://localhost:5200').replace(/\/$/, '');
const out = process.argv[3] ?? 'screens';
mkdirSync(out, { recursive: true });

async function settle(page: Page, ms = 900) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.locator('mat-progress-bar').first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(ms);
}
async function shot(page: Page, name: string, keepPointer = false) {
  if (!keepPointer) { await page.mouse.move(1595, 895); await page.waitForTimeout(350); } // no stray hover tooltips
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log('captured', name);
}

(async () => {
  const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'msedge' });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.5, colorScheme: 'light' });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  // Login
  await page.goto(`${base}/login`);
  await settle(page, 2800);
  await shot(page, '01-login');
  await page.getByLabel('Email or user name').fill('demo.admin');
  await page.locator('input[formcontrolname="password"]').fill(demoPassword());
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await page.waitForURL(/\/dashboard/);
  await page.locator('button.kcard').first().waitFor();
  await settle(page, 1500);
  await shot(page, '02-dashboard');
  await page.getByText('Business unit statistics').scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 200);
  await settle(page, 800);
  await shot(page, '03-dashboard-business-units');

  // Four reports - overview tab
  for (const id of ['insurance-default', 'active-accounts', 'compliance', 'waived-deficiencies']) {
    await page.goto(`${base}/reports/${id}`);
    await page.locator('app-analytics-chart canvas').first().waitFor();
    await settle(page, 1500);
    await shot(page, `04-report-${id}`);
  }

  // Compliance: data grid, AI analysis
  await page.goto(`${base}/reports/compliance?tab=data`);
  await page.locator('app-report-grid tbody tr').first().waitFor();
  await settle(page);
  await shot(page, '05-report-data-grid');
  await page.getByRole('tab', { name: /AI Analysis/ }).click();
  await page.getByText('Executive summary').waitFor();
  await settle(page);
  await shot(page, '06-ai-analysis');

  // Drill-down: business-unit quick filter on Waived Deficiency
  await page.goto(`${base}/reports/waived-deficiencies`);
  await page.locator('app-report-kpi').first().waitFor();
  await page.locator('mat-form-field', { hasText: 'Business unit' }).locator('mat-select').click();
  await page.getByRole('option', { name: 'Construction Services' }).click();
  await page.locator('.filter-chip').first().waitFor();
  await settle(page, 1500);
  await shot(page, '07-filtered-overview');

  // Columns drawer and export menu
  await page.goto(`${base}/reports/active-accounts?tab=data`);
  await page.locator('app-report-grid tbody tr').first().waitFor();
  await settle(page);
  await page.getByRole('button', { name: /Columns/ }).click();
  await page.locator('app-column-manager').waitFor();
  await settle(page, 700);
  await shot(page, '08-column-manager');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  await page.locator('app-export-menu button').first().click();
  await page.getByRole('menuitem', { name: 'Analytics PDF' }).waitFor();
  await page.waitForTimeout(500);
  await shot(page, '09-export-menu', true);
  await page.keyboard.press('Escape');

  // AI assistant
  await page.goto(`${base}/assistant`);
  await page.getByRole('button', { name: /Find non-compliant vendors/ }).click();
  await page.locator('app-ai-result').last().getByText('Compliance Status is Non-Compliant').first().waitFor({ timeout: 30_000 });
  await settle(page, 1200);
  await shot(page, '10-ai-assistant');

  // Voice search page (microphone input itself cannot be captured in an automated browser)
  await page.goto(`${base}/voice`);
  await settle(page, 1000);
  await shot(page, '11-voice-search');

  // Live figures for the presentation charts
  const api = async (path: string) => (await page.request.get(`${base}/api${path}`)).json();
  const data = {
    capturedAt: new Date().toISOString(),
    reports: (await api('/reports')).data,
    dashboard: (await api('/dashboard/summary')).data,
    compliance: (await api('/reports/compliance/analytics')).data,
    defaults: (await api('/reports/insurance-default/analytics')).data,
    aiStatus: (await api('/ai/status')).data,
  };
  writeFileSync(`${out}/live-data.json`, JSON.stringify(data, null, 2));
  console.log('saved live-data.json; console errors:', errors.length ? errors : 'none');
  await browser.close();
})();
