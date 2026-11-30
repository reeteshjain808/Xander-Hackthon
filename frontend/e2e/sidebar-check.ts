/**
 * Checks that the page content fills the space freed when the sidebar collapses (servers must be running).
 * Usage: npx tsx e2e/sidebar-check.ts <outDir>
 */
import { chromium } from '@playwright/test';
import { demoPassword } from './auth-helpers';

const out = process.argv[2] ?? 'e2e-screenshots';

(async () => {
  const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'msedge' });
  for (const [name, width, height] of [['desktop', 1440, 900], ['laptop', 1100, 800]] as const) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('http://localhost:4200/login');
    await page.getByLabel('Email or user name').fill('demo.admin');
    await page.locator('input[formcontrolname="password"]').fill(demoPassword());
    await page.getByRole('button', { name: /^Sign in/ }).click();
    await page.waitForURL(/\/dashboard/);
    await page.waitForLoadState('networkidle');

    const measure = () => page.evaluate(() => ({
      sidebar: Math.round(document.querySelector('.sidebar')!.getBoundingClientRect().width),
      contentLeft: Math.round(document.querySelector('.content')!.getBoundingClientRect().left),
      contentWidth: Math.round(document.querySelector('.content')!.getBoundingClientRect().width),
    }));
    console.log(name, 'heading:', await page.locator('h1').first().innerText());
    const toggle = page.getByRole('button', { name: 'Toggle navigation' });
    const before = await measure();
    await toggle.click();
    await page.waitForTimeout(600);
    const collapsed = await measure();
    await page.screenshot({ path: `${out}/sidebar-collapsed-${name}.png` });
    await toggle.click();
    await page.waitForTimeout(600);
    const expanded = await measure();
    console.log(name, JSON.stringify({ before, collapsed, expanded }), 'console errors:', errors.length ? errors : 'none');
    await page.close();
  }
  await browser.close();
})();
