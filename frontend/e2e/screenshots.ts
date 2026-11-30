/**
 * Captures screenshots of the main pages for documentation / visual review.
 * Usage: npx tsx e2e/screenshots.ts <outDir>   (servers must be running)
 */
import { chromium } from '@playwright/test';

const out = process.argv[2] ?? 'e2e-screenshots';
const pages: [string, string, string?][] = [
  ['dashboard', '/dashboard'],
  ['default-overview', '/reports/insurance-default'],
  ['compliance-overview', '/reports/compliance'],
  ['compliance-data', '/reports/compliance?tab=data'],
  ['compliance-ai', '/reports/compliance?tab=ai'],
  ['waivers-overview', '/reports/waived-deficiencies'],
  ['accounts-overview', '/reports/active-accounts'],
  ['assistant', '/assistant?q=Compare%20compliance%20across%20business%20units'],
];

(async () => {
  const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'msedge' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  for (const [name, url] of pages) {
    await page.goto('http://localhost:4200' + url);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
    console.log('saved', name);
  }
  await browser.close();
})();
