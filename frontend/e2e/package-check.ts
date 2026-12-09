/**
 * Smoke-tests the packaged build (build\run.cmd) — API and web app served together on one port.
 * Usage: npx tsx e2e/package-check.ts [baseUrl] [screenshotDir]
 */
import { chromium } from '@playwright/test';
import { demoPassword } from './auth-helpers';

const base = process.argv[2] ?? 'http://localhost:5200';
const out = process.argv[3];

(async () => {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 2000));
  }
  const check = (name: string, ok: boolean, detail = '') => console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`);

  const unknownApi = await fetch(`${base}/api/does-not-exist`);
  check('unknown /api path returns 404, not the page', unknownApi.status === 404, String(unknownApi.status));
  check('data API requires sign-in', (await fetch(`${base}/api/reports`)).status === 401);
  const deep = await fetch(`${base}/reports/compliance`);
  check('deep link serves the app', deep.status === 200 && (await deep.text()).includes('<app-root'));

  const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'msedge' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${base}/reports/compliance`);
  await page.waitForURL(/\/login\?returnUrl=/);
  check('protected route redirects to login', true, page.url().replace(base, ''));
  await page.getByLabel('Email or user name').fill('demo.admin');
  await page.locator('input[formcontrolname="password"]').fill(demoPassword());
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await page.waitForURL(/\/reports\/compliance$/);
  await page.locator('h1', { hasText: 'Compliance Report' }).waitFor();
  check('sign-in returns to the requested report', true);
  await page.goto(`${base}/reports/compliance?tab=data`);
  await page.locator('app-report-grid tbody tr').first().waitFor();
  const widths = await page.evaluate(`(() => {
    const t = document.querySelector('app-report-grid table');
    const w = (e) => Math.round(e.getBoundingClientRect().width);
    return { th: [...t.querySelectorAll('thead th')].map(w), td: [...t.querySelectorAll('tbody tr:first-child td')].map(w) };
  })()`) as { th: number[]; td: number[] };
  check('grid header and data columns line up', widths.th.length > 0 && widths.th.every((v, i) => Math.abs(v - widths.td[i]) <= 1), `${widths.th.slice(0, 3)} vs ${widths.td.slice(0, 3)}`);
  const cookie = (await page.context().cookies()).find((c) => c.name === 'rd.session');
  check('session cookie is HttpOnly, Secure, SameSite=Strict', !!cookie && cookie.httpOnly && cookie.secure && cookie.sameSite === 'Strict');
  await page.goto(`${base}/dashboard`);
  await page.locator('button.kcard').first().waitFor();
  // The summary KPI cards (in .cards) must match what the dashboard API returns; other sections add their own kcards.
  const summary = await (await page.request.get(`${base}/api/dashboard/summary`)).json();
  const expectedCards = summary?.data?.cards?.length ?? -1;
  const shownCards = await page.locator('.cards button.kcard').count();
  check('dashboard loads with data', expectedCards > 0 && shownCards === expectedCards, `${shownCards} of ${expectedCards} KPI cards · ${await page.locator('h1').first().innerText()}`);
  if (out) await page.screenshot({ path: `${out}/package-dashboard.png` });
  await page.getByRole('button', { name: /Account menu/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForURL(/\/login\?reason=signedout/);
  check('sign out returns to login', true);
  check('no console errors', errors.length === 0, errors.join(' | ').slice(0, 300));
  await browser.close();
})();
