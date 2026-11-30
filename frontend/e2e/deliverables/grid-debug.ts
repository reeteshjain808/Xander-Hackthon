import { chromium } from '@playwright/test';
import { demoPassword } from '../auth-helpers';

// Plain string so the bundler cannot inject helpers (e.g. __name) into browser-side code.
const PROBE = `(() => {
  const tb = document.querySelector("app-report-grid tbody");
  const hits = [];
  const walk = (rules, ctx) => { for (const r of rules) { if (r.cssRules && !r.selectorText) walk(r.cssRules, (r.conditionText || r.media && r.media.mediaText || r.constructor.name)); else if (r.selectorText && r.style && r.style.display) { try { if (tb.matches(r.selectorText)) hits.push((ctx||"") + " | " + r.selectorText.slice(0,160) + " { display:" + r.style.display + " }"); } catch (e) {} } } };
  for (const sh of document.styleSheets) { try { walk(sh.cssRules, ""); } catch (e) {} }
  const t = document.querySelector('app-report-grid table');
  const w = (e) => Math.round(e.getBoundingClientRect().width);
  const cs = (sel) => { const e = t.querySelector(sel); const s = getComputedStyle(e); return s.display + '/' + s.position + '/' + Math.round(e.getBoundingClientRect().height) + 'h'; };
  return {
    tableW: w(t), layout: getComputedStyle(t).tableLayout,
    ths: [...t.querySelectorAll('thead th')].slice(0, 4).map(w),
    tds: [...t.querySelectorAll('tbody tr:first-child td')].slice(0, 4).map(w),
    thead: cs('thead'), tbody: cs('tbody'), trHead: cs('thead tr'), trBody: cs('tbody tr'),
    gapBelowHeader: Math.round(t.querySelector('tbody tr').getBoundingClientRect().top - t.querySelector('thead').getBoundingClientRect().bottom),
    colW: [...t.querySelectorAll('col')].slice(0, 4).map((c) => c.style.width + '=' + w(c)),
    firstTr: t.querySelector('tbody').firstElementChild.outerHTML.slice(0, 160),
  };
})()`;

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  for (const base of process.argv.slice(2)) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await page.goto(`${base}/login`);
    await page.getByLabel('Email or user name').fill('demo.admin');
    await page.locator('input[formcontrolname="password"]').fill(demoPassword());
    await page.getByRole('button', { name: /^Sign in/ }).click();
    await page.waitForURL(/dashboard/);
    await page.goto(`${base}/reports/compliance?tab=data`);
    await page.locator('app-report-grid tbody tr').first().waitFor();
    await page.waitForTimeout(1200);
    console.log(base, JSON.stringify(await page.evaluate(PROBE), null, 1));
    await page.close();
  }
  await browser.close();
})();
