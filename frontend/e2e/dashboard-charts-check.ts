/**
 * Checks the dashboard chart selection and chart tooltips against the running app.
 * - The dashboard shows only the default charts (5) until an administrator adds more.
 * - An administrator adds a chart type in Chart settings; every user then sees it; other users cannot change it.
 * - Tooltip text is readable (contrast) in light, dark and custom themes.
 * Restores the default charts and the default theme at the end.
 * Usage: npx tsx e2e/dashboard-charts-check.ts <baseUrl> <outDir>
 */
import { mkdirSync } from 'node:fs';
import { Browser, Page, chromium } from '@playwright/test';
import { demoPassword } from './auth-helpers';

const [base = 'http://localhost:4200', out = 'e2e-screenshots/dashboard-charts'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const failures: string[] = [];
const errors: string[] = [];
const expect = (ok: boolean, what: string) => { if (!ok) failures.push(what); console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); };

async function session(browser: Browser, user: string) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
  const res = await ctx.request.post(`${base}/api/auth/login`, { data: { userNameOrEmail: user, password: demoPassword(), rememberMe: false } });
  if (!res.ok()) throw new Error(`sign-in failed for ${user}: ${res.status()}`);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${user}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${user}: ${e.message}`));
  return { ctx, page };
}
const put = (page: Page, path: string, data: unknown) => page.request.put(`${base}/api${path}`, { data });
async function dashboard(page: Page) {
  await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
  await page.locator('.cards button.kcard').first().waitFor({ timeout: 60000 });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(1500);
}
const chartCount = (page: Page) => page.evaluate(`document.querySelectorAll('main app-chart, main app-chart-gallery, main app-chart-bars-3d, .main app-chart, .main app-chart-gallery, .main app-chart-bars-3d').length`) as Promise<number>;

/** Hovers a gallery chart until its tooltip shows; returns the tooltip's text/background contrast. */
async function tooltipContrast(page: Page, selector: string): Promise<{ ratio: number; text: string } | null> {
  const chart = page.locator(selector).first();
  await chart.scrollIntoViewIfNeeded();
  const box = await chart.boundingBox();
  if (!box) return null;
  const points: [number, number][] = [];
  for (const fy of [0.75, 0.6, 0.85, 0.45, 0.3]) for (let fx = 0.1; fx < 0.95; fx += 0.1) points.push([fx, fy]);
  for (const [fx, fy] of points) {
    await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy);
    await page.waitForTimeout(120);
    const r = (await page.evaluate(`(() => {
      const tip = document.querySelector('${selector} .tip'); if (!tip) return null;
      const parse = (c) => { const k = c.match(/color\\(srgb ([\\d.e-]+) ([\\d.e-]+) ([\\d.e-]+)/); if (k) return [+k[1] * 255, +k[2] * 255, +k[3] * 255]; const m = c.match(/rgba?\\(([^)]+)\\)/); return m ? m[1].split(/[ ,/]+/).filter(Boolean).slice(0, 3).map(Number) : null; };
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
      const cs = getComputedStyle(tip); const fg = parse(cs.color), bg = parse(cs.backgroundColor);
      if (!fg || !bg) return null;
      const a = lum(fg), b = lum(bg);
      return { ratio: Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100, text: tip.textContent.trim() };
    })()`)) as { ratio: number; text: string } | null;
    if (r) return r;
  }
  return null;
}

(async () => {
  const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'msedge' });
  const admin = await session(browser, 'demo.admin');
  const user = await session(browser, 'demo.user');
  const a = admin.page;

  // Start from the defaults.
  await put(a, '/preferences/dashboard-charts', { enabled: ['monthly-trends', 'compliance-rate', 'business-units', 'vendor-risk-mix', 'vendor-risk-by-unit', 'report-usage'], custom: [] });
  await put(a, '/preferences/theme', { active: { mode: 'light', palette: 'aurora' }, custom: [] });
  await dashboard(a);
  const defaults = await chartCount(a);
  expect(defaults >= 4 && defaults <= 6, `dashboard shows the default charts only (${defaults} charts)`);
  expect((await a.locator('text=Modern chart types').count()) === 0 && (await a.locator('text=Bar chart types').count()) === 0, 'the all-chart-types sections are gone from the dashboard');
  await a.screenshot({ path: `${out}/dashboard-default.png`, fullPage: true });

  // Admin adds a chart type in Chart settings.
  await a.goto(`${base}/chart-settings`);
  await a.getByTestId('chart-count').waitFor();
  expect((await a.getByTestId('chart-count').innerText()).includes('6 charts on the dashboard'), 'Chart settings shows 6 charts on the dashboard');
  expect((await a.getByTestId('charts-readonly').count()) === 0, 'an administrator can edit the selection');
  const treemapBtn = a.locator('button[data-chart="preset-treemap"]');
  await treemapBtn.waitFor({ timeout: 60000 });
  await treemapBtn.click();
  await a.waitForFunction(`document.querySelector('[data-testid="chart-count"]')?.textContent.includes('7 charts')`, undefined, { timeout: 15000 }).catch(() => undefined);
  expect((await a.getByTestId('chart-count').innerText()).includes('7 charts'), 'adding a chart type updates the count');
  await a.screenshot({ path: `${out}/chart-settings-admin.png` });
  await dashboard(a);
  expect((await chartCount(a)) === defaults + 1, `the added chart appears on the dashboard (${await chartCount(a)})`);
  expect((await a.locator('.section-kicker', { hasText: 'More charts' }).count()) === 1, 'added charts are shown under More charts');

  // Another user sees the same charts and cannot change them.
  await dashboard(user.page);
  expect((await chartCount(user.page)) === defaults + 1, 'another user sees the administrator’s chart selection');
  await user.page.goto(`${base}/chart-settings`);
  await user.page.getByTestId('charts-readonly').waitFor({ timeout: 30000 }).catch(() => undefined);
  expect((await user.page.getByTestId('charts-readonly').count()) === 1, 'a non-administrator sees the page read-only');
  expect(await user.page.locator('button[data-chart="monthly-trends"]').isDisabled(), 'a non-administrator cannot toggle charts');
  const forbidden = await put(user.page, '/preferences/dashboard-charts', { enabled: ['monthly-trends'], custom: [] });
  expect(forbidden.status() === 403, `the server refuses changes from a non-administrator (${forbidden.status()})`);
  await user.page.screenshot({ path: `${out}/chart-settings-readonly.png` });

  // Tooltips readable in light, dark and custom themes.
  const themes: [string, unknown][] = [
    ['aurora-light', { active: { mode: 'light', palette: 'aurora' }, custom: [] }],
    ['midnight-dark', { active: { mode: 'dark', palette: 'midnight' }, custom: [] }],
    ['modern-light', { active: { mode: 'light', palette: 'modern' }, custom: [] }],
    ['custom-light-card', { active: { mode: 'light', palette: 'custom', customId: 'tip-light' }, custom: [{ id: 'tip-light', name: 'Tip light', base: 'aurora', appearance: 'light', colors: { card: '#ffffff', text: '#111827' }, chart: [], animation: 'aurora', radius: 14 }] }],
    ['custom-dark-card', { active: { mode: 'dark', palette: 'custom', customId: 'tip-dark' }, custom: [{ id: 'tip-dark', name: 'Tip dark', base: 'ocean', appearance: 'dark', colors: { card: '#0f172a', text: '#e2e8f0' }, chart: [], animation: 'aurora', radius: 14 }] }],
  ];
  for (const [name, theme] of themes) {
    await put(a, '/preferences/theme', theme);
    await dashboard(a);
    for (const [label, sel] of [['treemap', 'app-chart-gallery[aria-label="Treemap Chart"], app-chart-gallery'], ['3D bars', 'app-chart-bars-3d']] as const) {
      const r = await tooltipContrast(a, sel.includes(',') ? 'app-chart-gallery' : sel);
      expect(!!r && r.ratio >= 4.5, `${name}: ${label} tooltip text is readable (${r ? r.ratio + ':1 "' + r.text.slice(0, 40) + '"' : 'no tooltip'})`);
      if (r) await a.screenshot({ path: `${out}/tooltip-${name}-${label.replace(' ', '')}.png` });
    }
  }

  // Restore defaults.
  await put(a, '/preferences/dashboard-charts', { enabled: ['monthly-trends', 'compliance-rate', 'business-units', 'vendor-risk-mix', 'vendor-risk-by-unit', 'report-usage'], custom: [] });
  await put(a, '/preferences/theme', { active: { mode: 'system', palette: 'aurora' }, custom: [] });
  await admin.ctx.close();
  await user.ctx.close();
  const real = errors.filter((e) => !/favicon/i.test(e));
  expect(real.length === 0, `no console errors${real.length ? ': ' + real.slice(0, 3).join(' | ') : ''}`);
  console.log(failures.length ? `\n${failures.length} FAILED:\n${failures.join('\n')}` : '\nALL PASSED');
  await browser.close();
  process.exit(failures.length ? 1 : 0);
})();
