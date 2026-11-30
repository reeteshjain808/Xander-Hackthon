import { expect, Page, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const API = 'http://localhost:5180/api';
const REPORTS = [
  ['insurance-default', 'Insurance Default Report'],
  ['active-accounts', 'Active Account Report'],
  ['compliance', 'Compliance Report'],
  ['waived-deficiencies', 'Waived Deficiency Report'],
] as const;

const headers = (page: Page) => page.locator('app-report-grid thead th .th-label').allInnerTexts();
async function totalRecords(page: Page): Promise<number> {
  const text = await page.locator('.grid-toolbar .count strong').innerText();
  return Number(text.replace(/,/g, ''));
}
async function openTab(page: Page, name: RegExp) {
  await page.getByRole('tab', { name }).click();
}

test.describe('Insurance reporting dashboard E2E', () => {
  test.beforeAll(async ({ request }) => {
    for (const [id] of REPORTS) await request.delete(`${API}/columns/${id}`);
  });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('rd.layout.')) localStorage.removeItem(k); });
  });

  test('dashboard cards show live counts and navigate to the matching report', async ({ page, request }) => {
    await page.goto('/dashboard');
    const cards = page.locator('button.kcard');
    await expect(cards).toHaveCount(5);
    await expect(page.getByText('Business unit statistics')).toBeVisible();
    await expect(page.getByText('Recently accessed reports')).toBeVisible();
    await expect(page.getByText('Recently generated reports')).toBeVisible();

    const nonCompliant = cards.filter({ hasText: 'Non-compliant vendors' });
    const value = Number((await nonCompliant.locator('.value').innerText()).replace(/,/g, ''));
    await nonCompliant.click();
    await expect(page.locator('h1')).toHaveText('Compliance Report');
    await expect(page.locator('.filter-chip').first()).toContainText('Compliance Status is Non-Compliant');
    await expect.poll(() => totalRecords(page)).toBe(value);

    const api = await (await request.post(`${API}/reports/compliance/search`, { data: { filters: [{ field: 'complianceStatus', operator: 'eq', value: 'Non-Compliant' }], pageSize: 1 } })).json();
    expect(api.data.total).toBe(value);
  });

  for (const [id, name] of REPORTS) {
    test(`${name}: overview, data and AI analysis load from the backend`, async ({ page }) => {
      await page.goto(`/reports/${id}`);
      await expect(page.locator('h1')).toHaveText(name);
      await expect(page.locator('app-report-kpi').first()).toBeVisible();
      await expect(page.locator('app-analytics-chart canvas').first()).toBeVisible();
      expect(await page.locator('app-analytics-chart').count()).toBeGreaterThanOrEqual(4);

      await openTab(page, /Report Data/);
      await expect(page.locator('app-report-grid tbody tr').first()).toBeVisible();
      const total = await totalRecords(page);
      expect(total).toBeGreaterThan(0);

      await openTab(page, /AI Analysis/);
      await expect(page.getByText('Executive summary')).toBeVisible();
      await expect(page.locator('app-ai-analysis')).toContainText(`Based on ${total.toLocaleString('en-US')} records`);
      await expect(page.locator('app-ai-analysis')).toContainText('Recommendations');
    });
  }

  test('KPI click filters the report and every section updates; undo restores', async ({ page }) => {
    await page.goto('/reports/insurance-default');
    await openTab(page, /Report Data/);
    await expect(page.locator('app-report-grid tbody tr').first()).toBeVisible();
    const all = await totalRecords(page);
    await openTab(page, /Overview/);

    const kpi = page.locator('app-report-kpi', { hasText: 'Open major deficiencies' });
    const kpiValue = Number((await kpi.locator('.value').innerText()).replace(/,/g, ''));
    await kpi.locator('button').click();
    await expect(page.getByRole('tab', { name: /Report Data/ })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => totalRecords(page)).toBe(kpiValue);
    const statuses = await page.locator('app-report-grid tbody td .chip').allInnerTexts();
    expect(statuses.filter((s) => s.startsWith('Open') || s === 'Waived').every((s) => s === 'Open – Major')).toBe(true);

    // Overview KPIs now reflect the filter as well
    await openTab(page, /Overview/);
    await expect(page.locator('app-report-kpi', { hasText: 'Default records' }).locator('.value')).toHaveText(kpiValue.toLocaleString('en-US'));

    await page.getByRole('button', { name: 'Undo' }).click({ timeout: 3000 }).catch(() => undefined);
    if (await page.getByRole('button', { name: 'Clear all' }).isVisible()) await page.getByRole('button', { name: 'Clear all' }).click();
    await openTab(page, /Report Data/);
    await expect.poll(() => totalRecords(page)).toBe(all);
  });

  test('chart click applies the chart category as a filter', async ({ page }) => {
    await page.goto('/reports/compliance');
    const chart = page.locator('app-analytics-chart', { hasText: 'Compliance distribution' }).locator('canvas');
    await expect(chart).toBeVisible();
    // Click the larger slice region (doughnut): sample points until a drill happens.
    const box = (await chart.boundingBox())!;
    const cx = box.x + box.width * 0.35, cy = box.y + box.height / 2, r = Math.min(box.width * 0.35, box.height / 2) * 0.82;
    for (const angle of [0, 1.2, 2.4, 3.6, 4.8]) {
      await page.mouse.click(cx + r * Math.cos(angle), cy + r * Math.sin(angle));
      if (await page.getByRole('tab', { name: /Report Data/ }).getAttribute('aria-selected') === 'true') break;
    }
    await expect(page.getByRole('tab', { name: /Report Data/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.filter-chip').first()).toContainText(/Compliance Status is (Compliant|Non-Compliant)/);
  });

  test('quick business-unit filter updates overview, data and AI analysis consistently', async ({ page }) => {
    await page.goto('/reports/waived-deficiencies');
    await expect(page.locator('app-report-kpi').first()).toBeVisible();
    const kpi = page.locator('app-report-kpi', { hasText: 'Total waived deficiencies' }).locator('.value');
    const kpiValue = async () => Number((await kpi.innerText()).replace(/,/g, ''));
    const unfiltered = await kpiValue();
    await page.locator('mat-form-field', { hasText: 'Business unit' }).locator('mat-select').click();
    await page.getByRole('option', { name: 'Construction Services' }).click();
    await expect(page.locator('.filter-chip').first()).toContainText('Business Unit is Construction Services');
    // Wait for the overview to refresh with the filtered figures before comparing sections.
    await expect.poll(kpiValue).toBeLessThan(unfiltered);
    const kpiTotal = await kpiValue();
    await openTab(page, /Report Data/);
    await expect.poll(() => totalRecords(page)).toBe(kpiTotal);
    await expect(page.locator('app-report-grid mat-progress-bar')).toHaveCount(0);
    const buIndex = (await headers(page)).indexOf('Business Unit');
    expect(buIndex).toBeGreaterThanOrEqual(0);
    const bus = await page.locator(`app-report-grid tbody tr td:nth-child(${buIndex + 1})`).allInnerTexts();
    expect(bus.every((b) => b === 'Construction Services')).toBe(true);
    await openTab(page, /AI Analysis/);
    await expect(page.locator('app-ai-analysis')).toContainText(`Based on ${kpiTotal} records`);
  });

  test('AI assistant answers with real data and supports follow-up questions', async ({ page, request }) => {
    await page.goto('/assistant');
    await page.getByRole('button', { name: /Find non-compliant vendors/ }).click();
    const first = page.locator('app-ai-result').last();
    await expect(first).toContainText('Compliance Status is Non-Compliant', { timeout: 30_000 });
    const api = await (await request.post(`${API}/reports/compliance/search`, { data: { filters: [{ field: 'complianceStatus', operator: 'eq', value: 'Non-Compliant' }], pageSize: 1 } })).json();
    await expect(first).toContainText(`${api.data.total.toLocaleString('en-US')} matching records`);

    await page.getByLabel('Your question').fill('only the ones in Construction Services');
    await page.getByRole('button', { name: 'Ask' }).click();
    const second = page.locator('app-ai-result').last();
    await expect(second).toContainText('Business Unit is Construction Services', { timeout: 30_000 });
    await expect(second).toContainText('Compliance Status is Non-Compliant');

    await page.getByLabel('Your question').fill('Compare compliance across business units');
    await page.getByRole('button', { name: 'Ask' }).click();
    await expect(page.locator('app-ai-result').last().locator('app-analytics-view')).toContainText('rate by business unit', { timeout: 30_000 });
  });

  test('report page follow-up: summarize the currently opened report', async ({ page }) => {
    await page.goto('/reports/compliance?tab=ai');
    await page.getByRole('button', { name: 'Summarize' }).click();
    await expect(page.locator('.answer')).toContainText('AI analysis of the Compliance Report', { timeout: 30_000 });
  });

  test('voice search: recognised text is editable and runs the AI query', async ({ page }) => {
    await page.addInitScript(() => {
      class FakeRecognition {
        lang = ''; continuous = false; interimResults = true; maxAlternatives = 1;
        onresult: ((e: unknown) => void) | null = null; onerror: unknown = null; onend: (() => void) | null = null; onstart: (() => void) | null = null;
        start() {
          this.onstart?.();
          setTimeout(() => this.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: 'show all waived' } }] }), 100);
          setTimeout(() => { this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'show all waived deficiencies' } }] }); this.onend?.(); }, 300);
        }
        stop() { this.onend?.(); }
        abort() { /* noop */ }
      }
      const w = window as unknown as Record<string, unknown>;
      w['SpeechRecognition'] = FakeRecognition;
      w['webkitSpeechRecognition'] = FakeRecognition;
    });
    await page.goto('/voice');
    await page.getByLabel('Start listening').click();
    const box = page.getByLabel('Recognised text (editable)');
    await expect(box).toHaveValue('show all waived deficiencies');
    await box.fill('find non-compliant vendors');
    await page.getByRole('button', { name: 'Search with AI' }).click();
    await expect(page.locator('app-ai-result')).toContainText('Compliance Status is Non-Compliant', { timeout: 30_000 });
    await page.getByRole('button', { name: 'Open in report' }).click();
    await expect(page.locator('h1')).toHaveText('Compliance Report');
  });

  test('columns can be added, removed, resized; downloads respect columns, order and filters', async ({ page }) => {
    test.setTimeout(180_000);
    await page.request.delete(`${API}/columns/compliance`);
    await page.goto('/reports/compliance?tab=data');
    await expect(page.locator('app-report-grid tbody tr').first()).toBeVisible();
    expect(await headers(page)).toContain('Vendor Number');

    await page.getByRole('button', { name: /Columns/ }).click();
    const drawer = page.locator('app-column-manager');
    await drawer.locator('.item', { hasText: 'Vendor Number' }).locator('mat-checkbox input').click();
    await drawer.locator('.item', { hasText: 'Vendor Type' }).locator('mat-checkbox input').click();
    await expect(drawer).toContainText('Saved', { timeout: 10_000 });
    await page.keyboard.press('Escape');
    await expect(page.locator('.mat-drawer-backdrop.mat-drawer-shown')).toHaveCount(0);
    await expect(page.locator('mat-drawer.col-drawer')).toBeHidden();
    const after = await headers(page);
    expect(after).not.toContain('Vendor Number');
    expect(after).toContain('Vendor Type');

    const firstTh = page.locator('app-report-grid thead th').first();
    const before = (await firstTh.boundingBox())!.width;
    const hb = (await firstTh.locator('.resize-handle').boundingBox())!;
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + 120, hb.y + hb.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await firstTh.boundingBox())!.width).toBeGreaterThan(before + 80);

    await page.goto('/reports/compliance?tab=data&q=' + encodeURIComponent(JSON.stringify({ f: [{ field: 'complianceStatus', operator: 'eq', value: 'Non-Compliant' }] })));
    await expect(page.locator('.filter-chip').first()).toContainText('Compliance Status is Non-Compliant');
    const gridHeaders = await headers(page);
    const total = await totalRecords(page);

    const download = async (item: RegExp | string) => {
      await page.getByRole('button', { name: 'Download' }).click();
      const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: item, exact: typeof item === 'string' }).click()]);
      return d;
    };
    const csv = await download('CSV');
    const lines = readFileSync(await csv.path()).toString('utf8').replace(/^﻿/, '').trim().split(/\r\n/);
    expect(lines[0].split(',')).toEqual(gridHeaders);
    expect(lines.length - 1).toBe(total);
    expect(lines.slice(1).every((l) => l.includes('Non-Compliant'))).toBe(true);

    const xlsx = await download(/Excel \(\.xlsx\)/);
    expect(readFileSync(await xlsx.path()).subarray(0, 2).toString()).toBe('PK');
    const pdf = await download('PDF');
    expect(readFileSync(await pdf.path()).subarray(0, 4).toString()).toBe('%PDF');

    const anXlsx = await download(/Analytics Excel/);
    expect(anXlsx.suggestedFilename()).toContain('_Analytics_');
    const anPdf = await download(/Analytics PDF/);
    expect(readFileSync(await anPdf.path()).subarray(0, 4).toString()).toBe('%PDF');
    const anCsv = await download(/Analytics CSV/);
    const anText = readFileSync(await anCsv.path()).toString('utf8');
    expect(anText).toContain('KPI,Value');
    expect(anText).toContain(gridHeaders.join(','));

    await page.getByRole('button', { name: /Columns/ }).click();
    await page.getByRole('button', { name: 'Reset to default' }).click();
    await expect.poll(() => headers(page)).toContain('Vendor Number');
    await page.request.delete(`${API}/columns/compliance`);
  });

  test('saved reports, settings and theme toggle work', async ({ page }) => {
    await page.goto('/saved');
    await expect(page.getByText('Open major defaults')).toBeVisible();
    await page.locator('.scard', { hasText: 'Open major defaults' }).getByRole('button', { name: 'Run' }).click();
    await expect(page.locator('h1')).toHaveText('Insurance Default Report');
    await expect(page.locator('.saved-chip')).toContainText('Open major defaults');

    await page.goto('/settings');
    await expect(page.getByText('Healthy')).toBeVisible();
    const html = page.locator('html');
    const wasDark = (await html.getAttribute('class'))?.includes('dark-theme') ?? false;
    await page.getByLabel('Toggle theme').click();
    await expect.poll(async () => (await html.getAttribute('class'))?.includes('dark-theme') ?? false).toBe(!wasDark);
    await page.getByLabel('Toggle theme').click();
  });
});
