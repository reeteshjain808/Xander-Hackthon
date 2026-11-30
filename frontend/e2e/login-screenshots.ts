/**
 * Captures the login page at several viewport sizes (servers must be running).
 * Usage: npx tsx e2e/login-screenshots.ts <outDir>
 */
import { chromium } from '@playwright/test';

const out = process.argv[2] ?? 'e2e-screenshots';
const sizes: [string, number, number][] = [['login-desktop', 1440, 900], ['login-laptop', 1280, 800], ['login-tablet', 834, 1112], ['login-mobile', 390, 844]];

(async () => {
  const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'msedge' });
  for (const [name, width, height] of sizes) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('http://localhost:4200/login');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2600); // let entrance animations finish
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
    console.log(name, 'horizontal overflow:', overflow, 'console errors:', errors.length ? errors : 'none');
    await page.close();
  }
  await browser.close();
})();
