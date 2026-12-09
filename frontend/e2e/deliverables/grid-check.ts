/**
 * Checks the report grid layout: header and data columns share widths, header names are not clipped.
 * Usage: npx tsx e2e/deliverables/grid-check.ts <baseUrl> <screenshot.png> [reportId]
 */
import { chromium } from '@playwright/test';
import { demoPassword } from '../auth-helpers';

const [base, out, report = 'active-accounts'] = process.argv.slice(2);
const PROBE = `(() => {
  const t = document.querySelector('app-report-grid table');
  const w = (e) => Math.round(e.getBoundingClientRect().width);
  const ths = [...t.querySelectorAll('thead th')];
  const tds = [...t.querySelectorAll('tbody tr:first-child td')];
  const clipped = ths.map((th) => th.querySelector('.th-label')).filter((l) => l.scrollWidth > l.clientWidth + 1 || l.scrollHeight > l.clientHeight + 1).map((l) => l.textContent.trim());
  const cellsClipped = [...t.querySelectorAll('tbody td')].filter((td) => td.scrollWidth > td.clientWidth + 1).length;
  return { aligned: ths.every((th, i) => Math.abs(w(th) - w(tds[i])) <= 1), headerHeight: Math.round(t.querySelector('thead').getBoundingClientRect().height),
    gapBelowHeader: Math.round(t.querySelector('tbody tr').getBoundingClientRect().top - t.querySelector('thead').getBoundingClientRect().bottom),
    clippedHeaders: clipped, clippedCells: cellsClipped, headers: ths.map((th) => th.querySelector('.th-label').textContent.trim()) };
})()`;

(async () => {
  const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'msedge' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${base}/login`);
  await page.getByLabel('Email or user name').fill('demo.admin');
  await page.locator('input[formcontrolname="password"]').fill(demoPassword());
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await page.waitForURL(/dashboard/);
  await page.goto(`${base}/reports/${report}?tab=data`);
  await page.locator('app-report-grid tbody tr').first().waitFor();
  await page.waitForTimeout(1200);
  console.log(JSON.stringify(await page.evaluate(PROBE)));
  await page.mouse.move(1430, 890);
  await page.locator('app-report-grid').screenshot({ path: out });
  await browser.close();
})();
