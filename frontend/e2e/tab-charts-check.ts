/**
 * Checks that report charts keep their colours after switching tabs (Overview -> Report Data -> AI Analysis -> Overview).
 * Before the fix, charts came back solid black. Measures the share of near-black pixels in every chart canvas.
 * Usage: npx tsx e2e/tab-charts-check.ts <baseUrl> <outDir>
 */
import { mkdirSync } from 'node:fs';
import { Page, chromium } from '@playwright/test';
import { demoPassword } from './auth-helpers';

const [base = 'http://localhost:4200', out = 'e2e-screenshots/tab-charts'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const failures: string[] = [];
const errors: string[] = [];
const expect = (ok: boolean, what: string) => { if (!ok) failures.push(what); console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); };

/** For each visible chart canvas: share of drawn pixels that are near-black. */
const BLACK = `(() => [...document.querySelectorAll('canvas')].filter((c) => c.offsetParent && c.width > 50 && c.height > 50 && !c.closest('app-ai-backdrop')).map((c) => {
  const ctx = c.getContext('2d'); if (!ctx) return null;
  const d = ctx.getImageData(0, 0, c.width, c.height).data; let drawn = 0, black = 0;
  for (let i = 0; i < d.length; i += 4 * 9) { if (d[i + 3] < 200) continue; drawn++; if (d[i] < 25 && d[i + 1] < 25 && d[i + 2] < 25) black++; }
  return { drawn, share: drawn ? Math.round((black / drawn) * 100) : 0 };
}).filter(Boolean))()`;

async function tab(page: Page, name: RegExp) {
  await page.getByRole('tab', { name }).click();
  await page.waitForTimeout(1200);
}

(async () => {
  const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'msedge' });
  for (const mode of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.request.post(`${base}/api/auth/login`, { data: { userNameOrEmail: 'demo.admin', password: demoPassword() } });
    await ctx.request.put(`${base}/api/preferences/theme`, { data: { active: { mode, palette: 'aurora' }, custom: [] } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    for (const id of ['insurance-default', 'active-accounts', 'compliance', 'waived-deficiencies', 'vendor-risk']) {
      await page.goto(`${base}/reports/${id}`, { waitUntil: 'domcontentloaded' });
      await page.locator('app-analytics-chart canvas').first().waitFor({ timeout: 60000 });
      await page.waitForTimeout(1500);
      const before = (await page.evaluate(BLACK)) as { drawn: number; share: number }[];
      await tab(page, /Report Data/);
      await tab(page, /AI Analysis/);
      await tab(page, /Overview/);
      await page.waitForTimeout(800);
      const after = (await page.evaluate(BLACK)) as { drawn: number; share: number }[];
      const worst = Math.max(0, ...after.map((c) => c.share));
      expect(after.length > 0 && after.length >= before.length, `${mode} ${id}: charts are drawn again after switching tabs (${after.length} of ${before.length})`);
      // Text, outlines and dark slices can be dark; a chart that came back black is almost entirely black.
      expect(worst < 60, `${mode} ${id}: no chart turned black (largest near-black share ${worst}%)`);
      await page.screenshot({ path: `${out}/${mode}-${id}-after-tabs.png` });
    }
    await ctx.request.put(`${base}/api/preferences/theme`, { data: { active: { mode: 'system', palette: 'aurora' }, custom: [] } });
    await ctx.close();
  }
  const real = errors.filter((e) => !/favicon/i.test(e));
  expect(real.length === 0, `no console errors${real.length ? ': ' + real.slice(0, 3).join(' | ') : ''}`);
  console.log(failures.length ? `\n${failures.length} FAILED:\n${failures.join('\n')}` : '\nALL PASSED');
  await browser.close();
  process.exit(failures.length ? 1 : 0);
})();
