/**
 * End-to-end check of custom themes (per user) and the dashboard AI search, against the running app and API.
 * Custom themes: create with live preview, save & apply, persists after refresh and on the sign-in page, kept per user
 * (another account is not affected), duplicate, delete. AI search: curated and data suggestions, a suggestion fills the
 * box and returns real records, follow-ups, an unsupported question. Test themes are removed again at the end.
 * Usage: npx tsx e2e/custom-theme-search-check.ts <baseUrl> <outDir>
 */
import { mkdirSync } from 'node:fs';
import { Browser, Page, chromium } from '@playwright/test';
import { demoPassword } from './auth-helpers';

const [base = 'http://localhost:4200', out = 'e2e-screenshots/custom'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const failures: string[] = [];
const errors: string[] = [];
const expect = (ok: boolean, what: string) => { if (!ok) failures.push(what); console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); };
const rootVar = (page: Page, name: string) => page.evaluate(`getComputedStyle(document.documentElement).getPropertyValue('${name}').trim()`) as Promise<string>;
const inlineVar = (page: Page, name: string) => page.evaluate(`document.documentElement.style.getPropertyValue('${name}')`) as Promise<string>;

async function session(browser: Browser, user: string) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${user}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${user}: ${e.message}`));
  // Sessions start through the sign-in API (the sign-in form itself is exercised after signing out below).
  const res = await ctx.request.post(`${base}/api/auth/login`, { data: { userNameOrEmail: user, password: demoPassword(), rememberMe: false } });
  if (!res.ok()) throw new Error(`sign-in failed for ${user}: ${res.status()}`);
  await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/\/dashboard/, { timeout: 30000 });
  return { ctx, page };
}
async function signIn(page: Page, user: string) {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email or user name').fill(user, { timeout: 60000 });
  await page.locator('input[formcontrolname="password"]').fill(demoPassword());
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 30000 });
}
async function settle(page: Page, ms = 700) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(ms);
}
async function themeState(page: Page) {
  return page.evaluate(`fetch('/api/preferences/theme', { credentials: 'include' }).then((r) => r.json()).then((j) => j.data)`) as Promise<{ saved: boolean; active: { palette: string; customId?: string }; custom: { id: string; name: string }[] }>;
}

(async () => {
  const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'msedge' });

  // ---------------- custom themes ----------------
  const admin = await session(browser, 'demo.admin');
  const p = admin.page;
  const userA = await session(browser, 'demo.user');
  const before = await themeState(userA.page);

  await p.goto(`${base}/settings`);
  await settle(p);
  await p.getByTestId('create-theme').click();
  await p.getByTestId('theme-editor').waitFor();
  expect(await p.getByRole('button', { name: 'Save theme' }).isDisabled(), 'a theme needs a name before it can be saved');
  await p.getByTestId('theme-name').fill('E2E Brand');
  await p.locator('[data-combo="slate-teal"]').click();
  await p.locator('[data-color="primary"] input.hex').fill('#ff8a3d');
  await p.locator('[data-color="primary"] input.hex').press('Enter');
  await p.locator('[data-anim="network"]').click();
  await p.locator('.radius input[type="range"]').evaluate((el) => { (el as HTMLInputElement).value = '20'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.waitForTimeout(800);
  const previewPrimary = (await p.getByTestId('theme-preview').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--rd-primary'))) as string;
  expect(previewPrimary === '#ff8a3d', `live preview shows the edited colour (${previewPrimary})`);
  expect((await inlineVar(p, '--rd-primary')) === '', 'editing does not change the app before Apply');
  await p.getByTestId('theme-editor').screenshot({ path: `${out}/editor.png` });
  await p.locator('#theme').screenshot({ path: `${out}/settings-custom-preview.png` });

  // Reset a single colour, set it again.
  await p.locator('[data-color="primary"] button.reset').click();
  await p.waitForTimeout(300);
  const afterReset = (await p.getByTestId('theme-preview').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--rd-primary'))) as string;
  expect(afterReset !== '#ff8a3d', 'resetting one colour returns it to the base value');
  await p.locator('[data-color="primary"] input.hex').fill('#ff8a3d');
  await p.locator('[data-color="primary"] input.hex').press('Enter');

  await p.getByRole('button', { name: 'Save & apply' }).click();
  await p.waitForFunction(`document.documentElement.style.getPropertyValue('--rd-primary') === '#ff8a3d'`, undefined, { timeout: 10000 }).catch(() => undefined);
  expect((await inlineVar(p, '--rd-primary')) === '#ff8a3d', 'Save & apply restyles the whole app');
  expect((await p.getByTestId('active-theme').innerText()).includes('E2E Brand'), 'the custom theme is shown as active');
  expect((await rootVar(p, '--rd-radius')) === '20px', 'corner radius applied');
  expect((await p.evaluate(`document.documentElement.getAttribute('data-bg-anim')`)) === 'network', 'background animation style applied');
  const saved = await themeState(p);
  expect(saved.saved && saved.active.palette === 'custom' && saved.custom.some((c) => c.name === 'E2E Brand'), 'saved to the server for this user');

  for (const [name, path] of [['dashboard', '/dashboard'], ['report', '/reports/compliance'], ['assistant', '/assistant']]) {
    await p.goto(`${base}${path}`);
    await settle(p, 1200);
    expect((await inlineVar(p, '--rd-primary')) === '#ff8a3d', `custom theme kept on ${name}`);
    await p.screenshot({ path: `${out}/custom-${name}.png` });
  }
  await p.reload();
  await settle(p);
  expect((await inlineVar(p, '--rd-primary')) === '#ff8a3d', 'custom theme survives a refresh');

  // Sign-in page shows the user's theme after sign-out.
  await p.locator('.avatar-btn').click();
  await p.getByRole('menuitem', { name: 'Sign out' }).click();
  await p.waitForURL(/\/login/);
  await settle(p, 1500);
  expect((await inlineVar(p, '--rd-primary')) === '#ff8a3d', 'sign-in page uses the custom theme');
  await p.screenshot({ path: `${out}/login-custom.png` });
  await signIn(p, 'demo.admin');
  await settle(p);
  expect((await inlineVar(p, '--rd-primary')) === '#ff8a3d', 'custom theme restored after signing in again');

  // Another user is not affected.
  const other = await themeState(userA.page);
  expect(!other.custom.some((c) => c.name === 'E2E Brand') && other.active.palette === before.active.palette, 'another user’s themes are unaffected');
  await userA.page.reload();
  await settle(userA.page);
  expect((await inlineVar(userA.page, '--rd-primary')) !== '#ff8a3d', 'another user does not see this user’s custom theme');

  // Duplicate, then delete both (with confirmation).
  await p.goto(`${base}/settings`);
  await settle(p);
  await p.locator('[data-custom-option] button[aria-label="Duplicate E2E Brand"]').click();
  await p.waitForTimeout(800);
  expect((await p.locator('[data-custom-option]').count()) >= 2, 'duplicate creates a copy');
  for (const name of ['E2E Brand copy', 'E2E Brand']) {
    await p.locator(`[data-custom-option] button[aria-label="Delete ${name}"]`).click();
    await p.getByRole('button', { name: 'Delete', exact: true }).click();
    await p.waitForTimeout(800);
  }
  const after = await themeState(p);
  expect(!after.custom.some((c) => c.name.startsWith('E2E Brand')), 'delete removes the themes after confirmation');
  expect((await inlineVar(p, '--rd-primary')) === '', 'deleting the theme in use falls back to a preset');
  await p.getByRole('button', { name: /Reset to default/ }).click().catch(() => undefined);
  await p.waitForTimeout(800);

  // ---------------- dashboard AI search ----------------
  await p.goto(`${base}/dashboard`);
  await p.getByTestId('ai-search').waitFor();
  await p.getByTestId('ai-search-open').click();
  await p.locator('[data-kind="predefined"]').first().waitFor({ timeout: 20000 });
  const counts = (await p.evaluate(`({ pre: document.querySelectorAll('[data-kind="predefined"]').length, data: document.querySelectorAll('[data-kind="data"]').length,
    groups: [...document.querySelectorAll('.group .g-title')].map((g) => g.textContent.trim()) })`)) as { pre: number; data: number; groups: string[] };
  expect(counts.pre === 16 && counts.groups.length === 4, `16 suggested questions across the 4 reports (${counts.pre}, ${counts.groups.length} groups)`);
  expect(counts.data > 0, `suggestions from current data are shown (${counts.data})`);
  await p.getByTestId('ai-search').screenshot({ path: `${out}/ai-search.png` });

  const q = 'Show compliant and non-compliant vendors';
  await p.locator('[data-kind="predefined"]', { hasText: q }).click();
  await p.waitForURL(/\/assistant/, { timeout: 15000 });
  await p.locator('.bubble', { hasText: q }).waitFor({ timeout: 60000 });
  await p.getByText(/matching records/).first().waitFor({ timeout: 60000 });
  await settle(p, 1500);
  const answer = await p.locator('.bot-body').last().innerText();
  const m = answer.match(/([\d,]+)\s+matching records/);
  expect(!!m && Number(m[1].replace(/,/g, '')) > 0, `Ask AI shows real records (${m?.[1] ?? 'none'})`);
  expect(await p.getByRole('button', { name: /Open in report/ }).isVisible(), 'the answer links to the report with its filters');
  await p.screenshot({ path: `${out}/ai-search-answer.png` });

  const followText = 'Summarize this report';
  await p.getByLabel('Your question').fill(followText);
  await p.locator('form.composer').getByRole('button', { name: 'Ask' }).click();
  await p.locator('.bubble', { hasText: followText }).waitFor({ timeout: 60000 });

  await p.goto(`${base}/dashboard`);
  await p.getByTestId('ai-search').waitFor();
  await p.getByTestId('ai-search-open').click();
  await p.locator('[data-kind="data"]').first().waitFor({ timeout: 20000 });
  const dataSug = p.locator('[data-kind="data"]').first();
  const dataText = (await dataSug.evaluate((el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim())) as string;
  await dataSug.click();
  await p.waitForURL(/\/assistant/, { timeout: 15000 });
  await p.locator('.bubble', { hasText: dataText }).waitFor({ timeout: 60000 });
  await settle(p, 1200);
  const dataAnswer = await p.locator('.bot-body').last().innerText();
  const dm = dataAnswer.match(/([\d,]+)\s+matching records/);
  expect(!!dm && Number(dm[1].replace(/,/g, '')) > 0, `a data suggestion opens Ask AI with records ("${dataText}": ${dm?.[1] ?? 'none'})`);

  await p.goto(`${base}/dashboard`);
  await p.getByTestId('ai-search').waitFor();
  await p.getByTestId('ai-search-open').click();
  await p.locator('.tab', { hasText: 'Compliance' }).click();
  await p.waitForTimeout(1500);
  const groupNames = (await p.locator('.group .g-title').allInnerTexts()).map((t) => t.trim());
  expect(groupNames.length === 1 && groupNames[0].includes('Compliance'), `report tab shows that report's suggestions (${groupNames.join(', ')})`);
  expect((await p.locator('[data-kind="recent"]').count()) > 0, 'recent questions are suggested');

  await p.getByTestId('ai-search-input').fill('What is the weather in Paris tomorrow?');
  await p.getByTestId('ai-search-input').press('Enter');
  await p.waitForURL(/\/assistant/, { timeout: 15000 });
  await p.locator('.bubble', { hasText: 'weather' }).waitFor({ timeout: 60000 });
  await p.waitForFunction(`document.body.innerText.includes('which report you mean')`, undefined, { timeout: 60000 }).catch(() => undefined);
  expect((await p.locator('.bot-body').last().innerText()).includes('which report you mean'), 'an unsupported question is handled on Ask AI');
  await p.screenshot({ path: `${out}/ai-search-unsupported.png` });

  await admin.ctx.close();
  await userA.ctx.close();
  const realErrors = errors.filter((e) => !/favicon/i.test(e));
  expect(realErrors.length === 0, `no console errors${realErrors.length ? ': ' + realErrors.slice(0, 3).join(' | ') : ''}`);
  console.log(failures.length ? `\n${failures.length} FAILED:\n${failures.join('\n')}` : '\nALL PASSED');
  await browser.close();
  process.exit(failures.length ? 1 : 0);
})();
