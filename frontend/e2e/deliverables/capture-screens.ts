/**
 * Captures real screenshots of the running application and the live figures used in the presentation.
 * Usage: npx tsx e2e/deliverables/capture-screens.ts <baseUrl> <outDir>
 *   e.g. npx tsx e2e/deliverables/capture-screens.ts http://localhost:5200/Reportinsights ../Project_Deliverables/screenshots
 * A temporary custom theme is created for the theme screenshots and deleted again at the end (theme reset to default).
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
  await page.screenshot({ path: `${out}/${name}.png`, timeout: 60_000 });
  console.log('captured', name);
}
async function elementShot(page: Page, selector: string, name: string) {
  await page.mouse.move(1595, 895);
  await page.locator(selector).first().screenshot({ path: `${out}/${name}.png`, timeout: 60_000 });
  console.log('captured', name);
}

(async () => {
  const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'msedge' });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.5, colorScheme: 'light' });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  // Sign-in page: all five carousel slides (rotation paused so each slide is captured fully).
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('app-login-carousel .slide.active').waitFor();
  await page.locator('app-login-carousel .play').click();
  for (let i = 0; i < 5; i++) {
    await page.locator('app-login-carousel .dot').nth(i).click();
    await page.mouse.move(1595, 895);
    await page.waitForTimeout(2600); // entrance, chart drawing and count-up animations finish
    await shot(page, `01-login-s${i + 1}`);
  }
  await page.getByLabel('Email or user name').fill('demo.admin');
  await page.locator('input[formcontrolname="password"]').fill(demoPassword());
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await page.waitForURL(/\/dashboard/);
  await page.request.put(`${base}/api/preferences/theme`, { data: { active: { mode: 'light', palette: 'aurora' }, custom: [] } });
  await page.reload();
  await page.locator('button.kcard').first().waitFor();
  await page.getByTestId('ai-search-open').click();
  await page.locator('[data-kind="predefined"]').first().waitFor({ timeout: 30_000 });
  await settle(page, 1500);
  await shot(page, '02-dashboard');

  // Dashboard AI search: suggestions, then an answer with real records
  await elementShot(page, '[data-testid="ai-search"]', '03-ai-search');
  await page.locator('[data-kind="predefined"]', { hasText: 'Show compliant and non-compliant vendors' }).click();
  await page.waitForURL(/\/assistant/);
  await page.getByText(/matching records/).first().waitFor({ timeout: 60_000 });
  await settle(page, 1500);
  await page.evaluate(`window.scrollTo(0, 0)`);
  await settle(page, 600);
  await shot(page, '03-ai-search-answer');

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

  // Theme settings: presets, the custom theme editor, and a custom theme applied across the app
  await page.goto(`${base}/settings`);
  await page.locator('#theme').waitFor();
  await settle(page, 1500);
  await shot(page, '10-theme-presets');
  await page.getByTestId('create-theme').click();
  await page.getByTestId('theme-editor').waitFor();
  await page.getByTestId('theme-name').fill('Slate & Teal');
  await page.locator('[data-combo="slate-teal"]').click();
  await page.locator('[data-anim="network"]').click();
  await page.waitForTimeout(1200);
  await page.getByTestId('theme-editor').scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await shot(page, '11-theme-editor');
  await page.getByRole('button', { name: 'Save & apply' }).click();
  await page.waitForTimeout(1500);
  await page.goto(`${base}/dashboard`);
  await page.locator('button.kcard').first().waitFor();
  await settle(page, 2000);
  await shot(page, '12-custom-theme-dashboard');

  // Live figures for the presentation
  const api = async (path: string) => (await page.request.get(`${base}/api${path}`)).json();
  const data = {
    capturedAt: new Date().toISOString(),
    reports: (await api('/reports')).data,
    dashboard: (await api('/dashboard/summary')).data,
    compliance: (await api('/reports/compliance/analytics')).data,
    defaults: (await api('/reports/insurance-default/analytics')).data,
    accounts: (await api('/reports/active-accounts/analytics')).data,
    waivers: (await api('/reports/waived-deficiencies/analytics')).data,
    aiStatus: (await api('/ai/status')).data,
    suggestions: (await api('/ai/suggestions')).data,
  };
  writeFileSync(`${out}/live-data.json`, JSON.stringify(data, null, 2));

  // Clean up: remove the temporary custom theme and go back to the default theme.
  await page.request.put(`${base}/api/preferences/theme`, { data: { active: { mode: 'system', palette: 'aurora' }, custom: [] } });
  console.log('saved live-data.json; console errors:', errors.length ? errors : 'none');
  await browser.close();
})();
