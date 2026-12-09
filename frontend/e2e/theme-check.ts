/**
 * End-to-end check of Theme Settings against the running app (servers must be running).
 * Applies every theme through Settings, visits every page, and checks: the theme reaches <html>, previews do not apply,
 * no page reload happens, previews match the applied theme, text contrast, the animated sign-in background for every theme
 * (desktop, mobile, reduced motion), persistence across navigation / refresh / sign-in, System default and Reset.
 * Usage: npx tsx e2e/theme-check.ts <baseUrl> <outDir>
 */
import { mkdirSync } from 'node:fs';
import { Page, chromium } from '@playwright/test';
import { demoPassword } from './auth-helpers';

const [base = 'http://localhost:4200', out = 'e2e-screenshots/themes'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

const PALETTES = ['aurora', 'midnight', 'ocean', 'neural', 'modern', 'emerald'];
const MODES = ['light', 'dark'];
const REPORTS = ['insurance-default', 'active-accounts', 'compliance', 'waived-deficiencies'];
const PAGES: [string, string][] = [
  ['dashboard', '/dashboard'],
  ...REPORTS.flatMap((r): [string, string][] => [[`${r}-overview`, `/reports/${r}`], [`${r}-data`, `/reports/${r}?tab=data`], [`${r}-ai`, `/reports/${r}?tab=ai`]]),
  ['reports', '/reports'], ['assistant', '/assistant'], ['voice', '/voice'], ['history', '/history'], ['saved', '/saved'],
  ['columns', '/columns'], ['preferences', '/preferences'], ['settings', '/settings'],
];

/**
 * Lowest text contrast on the page. Each visible element with its own text is compared with the first solid background
 * behind it; elements over gradients or images are skipped (their background cannot be read reliably).
 */
const CONTRAST = `(() => {
  const parse = (c) => { const k = c.match(/color\\(srgb ([\\d.e-]+) ([\\d.e-]+) ([\\d.e-]+)(?: \\/ ([\\d.e-]+))?\\)/); if (k) return { r: +k[1] * 255, g: +k[2] * 255, b: +k[3] * 255, a: k[4] === undefined ? 1 : +k[4] }; const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const results = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!(el instanceof HTMLElement) || el.closest('svg, canvas, [aria-hidden="true"], .cdk-visually-hidden, [data-testid="theme-preview"], .tc-visual, .tc-swatches')) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (!own) continue;
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    if (!r.width || !r.height || cs.visibility === 'hidden' || Number(cs.opacity) < 0.6 || el.closest('[disabled], .mat-mdc-button-disabled, .mdc-button--disabled')) continue;
    const fg = parse(cs.color); if (!fg || fg.a < 0.5 || cs.webkitTextFillColor === 'rgba(0, 0, 0, 0)' || cs.color === 'rgba(0, 0, 0, 0)') continue;
    let bg = null, node = el, skip = false;
    while (node && node instanceof Element) { const s = getComputedStyle(node); if (s.backgroundImage !== 'none') { skip = true; break; } const c = parse(s.backgroundColor); if (c && c.a >= 0.9) { bg = c; break; } node = node.parentElement; }
    if (skip || !bg) continue;
    const L1 = lum(fg), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    results.push({ ratio: Math.round(ratio * 100) / 100, text: el.textContent.trim().slice(0, 40), size: parseFloat(cs.fontSize) });
  }
  results.sort((a, b) => a.ratio - b.ratio);
  return { checked: results.length, below45: results.filter((x) => x.ratio < 4.5).length, below3: results.filter((x) => x.ratio < 3), worst: results.slice(0, 3) };
})()`;

/** Resolves theme colours as they apply at an element (or <body>), to compare a preview with the applied theme. */
const TOKENS = ['--rd-primary', '--rd-bg', '--rd-surface', '--rd-text', '--rd-sidebar-top', '--rd-chart-1', '--rd-bd-1', '--rd-bd-particle'];
const resolveTokens = (page: Page, selector: string) => page.evaluate(`(() => {
  const el = document.querySelector(${JSON.stringify(selector)}); const probe = document.createElement('span'); el.appendChild(probe);
  const out = {}; for (const t of ${JSON.stringify(TOKENS)}) { probe.style.color = 'var(' + t + ')'; out[t] = getComputedStyle(probe).color; }
  probe.remove(); return out; })()`) as Promise<Record<string, string>>;

const htmlTheme = (page: Page) => page.evaluate(`({ palette: document.documentElement.getAttribute('data-palette'), dark: document.documentElement.classList.contains('dark-theme') })`) as Promise<{ palette: string; dark: boolean }>;
const failures: string[] = [];
const expect = (ok: boolean, what: string) => { if (!ok) failures.push(what); console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); };

async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(700); // chart animation is 400 ms
}

async function signIn(page: Page) {
  await page.goto(`${base}/login`);
  await page.getByLabel('Email or user name').fill('demo.admin');
  await page.locator('input[formcontrolname="password"]').fill(demoPassword());
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await page.waitForURL(/\/dashboard/);
}

async function applyTheme(page: Page, palette: string, mode: string) {
  if (!page.url().endsWith('/settings')) { await page.goto(`${base}/settings`); await settle(page); }
  await page.locator(`[data-palette-option="${palette}"]`).click();
  await page.locator(`[data-mode="${mode}"]`).click();
  const t = await htmlTheme(page);
  const modeMatches = mode === 'system' ? false : t.dark === (mode === 'dark');
  // Apply is enabled only when the choice differs from the active theme; click() waits for it to re-render enabled.
  if (t.palette !== palette || !modeMatches || mode === 'system') {
    const apply = page.getByRole('button', { name: 'Apply theme', exact: true });
    if (mode === 'system' && t.palette === palette && (await page.getByTestId('active-theme').innerText()).includes('System default')) return;
    await apply.click();
  }
  const now = await page.getByTestId('active-theme').innerText();
  if (!now.toLowerCase().includes(mode === 'system' ? 'system default' : mode)) failures.push(`Apply did not activate ${palette} ${mode} (${now})`);
}

(async () => {
  const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'msedge' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  await signIn(page);
  await page.goto(`${base}/settings`);
  await settle(page);
  expect((await page.getByTestId('active-theme').innerText()).includes('AI Aurora · System default'), 'default theme is AI Aurora · System default');

  // Selecting changes only the preview; Apply changes the app without a reload.
  await page.evaluate(`window.__noReload = true`);
  await page.locator('[data-palette-option="ocean"]').click();
  await page.locator('[data-mode="dark"]').click();
  expect((await page.getByTestId('theme-preview').getAttribute('data-palette')) === 'ocean', 'preview shows the selected palette');
  expect((await htmlTheme(page)).palette === 'aurora', 'selecting does not apply the theme');
  await page.waitForTimeout(600);
  await page.locator('#theme').screenshot({ path: `${out}/settings-preview-ocean-dark.png` });
  const previewTokens = await resolveTokens(page, '[data-testid="theme-preview"]');
  await page.getByRole('button', { name: 'Apply theme', exact: true }).click();
  const applied = await htmlTheme(page);
  expect(applied.palette === 'ocean' && applied.dark, 'Apply sets Ocean · Dark on the whole app');
  expect((await page.evaluate(`window.__noReload === true`)) as boolean, 'theme changed without a page reload');
  expect((await page.getByTestId('active-theme').innerText()).includes('Ocean Flow · Dark'), 'active theme is indicated');
  const appliedTokens = await resolveTokens(page, 'body');
  expect(JSON.stringify(previewTokens) === JSON.stringify(appliedTokens), 'the preview uses exactly the colours of the applied theme');
  expect((await page.locator('[data-palette-option="ocean"] .tag').innerText()).toLowerCase().includes('active'), 'the active theme card is marked Active');

  // "By design" themes switch the appearance when chosen.
  await page.locator('[data-palette-option="midnight"]').click();
  expect((await page.getByTestId('theme-preview').getAttribute('style'))?.includes('dark'), 'choosing Midnight Intelligence previews it dark');
  await page.locator('[data-palette-option="modern"]').click();
  expect((await page.getByTestId('theme-preview').getAttribute('style'))?.includes('light'), 'choosing Modern Light previews it light');
  await page.waitForTimeout(600);
  await page.locator('#theme').screenshot({ path: `${out}/settings-preview-modern.png` });
  await page.locator('[data-palette-option="ocean"]').click();
  await page.locator('[data-mode="dark"]').click();

  // Every palette × mode, every page.
  const contrastRows: string[] = [];
  for (const palette of PALETTES) {
    for (const mode of MODES) {
      await applyTheme(page, palette, mode);
      let pagesOk = 0, worst = 99, worstAt = '', below3 = 0;
      for (const [name, path] of PAGES) {
        await page.goto(`${base}${path}`);
        await settle(page);
        const t = await htmlTheme(page);
        if (t.palette === palette && t.dark === (mode === 'dark')) pagesOk++;
        else failures.push(`${palette}-${mode}: ${name} lost the theme (${JSON.stringify(t)})`);
        const c = (await page.evaluate(CONTRAST)) as { checked: number; below45: number; below3: { ratio: number; text: string }[]; worst: { ratio: number; text: string }[] };
        below3 += c.below3.length;
        if (c.below3.length) console.log(`  low contrast on ${palette}-${mode}/${name}: ${JSON.stringify(c.below3.slice(0, 4))}`);
        if (c.worst[0] && c.worst[0].ratio < worst) { worst = c.worst[0].ratio; worstAt = `${name}: "${c.worst[0].text}"`; }
        if (['dashboard', 'compliance-overview', 'active-accounts-data', 'waived-deficiencies-ai'].includes(name)) await page.screenshot({ path: `${out}/${palette}-${mode}-${name}.png` });
      }
      expect(pagesOk === PAGES.length, `${palette}-${mode}: theme kept on all ${PAGES.length} pages`);
      contrastRows.push(`${palette}-${mode}: lowest text contrast ${worst} (${worstAt}); elements below 3:1 = ${below3}`);

      // Popups: account menu, a dropdown and a dialog.
      if (mode === 'dark' || palette === 'modern') {
        await page.goto(`${base}/preferences`);
        await settle(page);
        await page.locator('mat-select').first().click();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${out}/${palette}-${mode}-dropdown.png` });
        await page.keyboard.press('Escape');
        await page.goto(`${base}/settings`);
        await settle(page);
        await page.getByRole('button', { name: /Reset demo data/ }).click();
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${out}/${palette}-${mode}-dialog.png` });
        await page.getByRole('button', { name: 'Cancel' }).click(); // never confirm: this would reset the data
        await page.locator('.avatar-btn').click();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${out}/${palette}-${mode}-menu.png` });
        await page.keyboard.press('Escape');
      }
    }
  }
  contrastRows.forEach((r) => console.log('INFO  ' + r));

  // Persistence: refresh, then sign out and back in.
  await applyTheme(page, 'emerald', 'dark');
  await page.reload();
  await settle(page);
  let t = await htmlTheme(page);
  expect(t.palette === 'emerald' && t.dark, 'theme survives a refresh');
  await page.locator('.avatar-btn').click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForURL(/\/login/);
  await settle(page);
  t = await htmlTheme(page);
  expect(t.palette === 'emerald' && t.dark, 'sign-in page uses the saved theme');
  await page.screenshot({ path: `${out}/login-emerald-dark.png` });
  await signIn(page);
  t = await htmlTheme(page);
  expect(t.palette === 'emerald' && t.dark, 'theme kept after signing in again');

  // System default follows the OS.
  await applyTheme(page, 'neural', 'system');
  expect(!(await htmlTheme(page)).dark, 'System default + OS light = light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(200);
  expect((await htmlTheme(page)).dark, 'System default switches to dark when the OS does');
  await page.goto(`${base}/dashboard`);
  await settle(page);
  await page.screenshot({ path: `${out}/neural-system-os-dark-dashboard.png` });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(200);
  expect(!(await htmlTheme(page)).dark, 'System default switches back to light');

  // Header quick switch keeps the palette.
  await page.getByRole('button', { name: 'Toggle theme' }).click();
  t = await htmlTheme(page);
  expect(t.palette === 'neural' && t.dark, 'header light/dark switch keeps the palette');

  // Reset to default.
  await page.goto(`${base}/settings`);
  await settle(page);
  await page.getByRole('button', { name: /Reset to default/ }).click();
  t = await htmlTheme(page);
  expect(t.palette === 'aurora' && !t.dark && (await page.getByTestId('active-theme').innerText()).includes('AI Aurora · System default'), 'Reset to default restores AI Aurora · System default');

  // Sign-in page: animated background per theme (a signed-out browser with the theme saved), desktop and mobile.
  const loginBgs = new Set<string>();
  for (const palette of PALETTES) {
    for (const mode of MODES) {
      for (const [device, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]] as const) {
        const ctx = await browser.newContext({ viewport, colorScheme: 'light', isMobile: device === 'mobile' });
        await ctx.addInitScript(`localStorage.setItem('rd.preferences', JSON.stringify({ theme: '${mode}', palette: '${palette}' }))`);
        const lp = await ctx.newPage();
        lp.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
        lp.on('pageerror', (e) => errors.push(e.message));
        await lp.goto(`${base}/login`);
        await lp.waitForSelector('input[formcontrolname="userNameOrEmail"]', { timeout: 60000 });
        await lp.waitForTimeout(1500);
        const info = (await lp.evaluate(`(() => {
          const c = document.querySelector('app-ai-backdrop canvas'); let lit = 0;
          if (c) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4 * 7) if (d[i] > 0) lit++; }
          const blob = document.querySelector('app-ai-backdrop .blob');
          const field = document.querySelector('input[formcontrolname="userNameOrEmail"]'); const fr = field.getBoundingClientRect();
          const top = document.elementFromPoint(fr.left + fr.width / 2, fr.top + fr.height / 2);
          return { palette: document.documentElement.getAttribute('data-palette'), bg: getComputedStyle(document.querySelector('.login')).backgroundColor,
            lit, animated: blob ? getComputedStyle(blob).animationName !== 'none' : false, fieldOnTop: top === field || field.contains(top) || !!top?.closest('mat-form-field'),
            scrollX: document.documentElement.scrollWidth > window.innerWidth + 1 };
        })()`)) as { palette: string; bg: string; lit: number; animated: boolean; fieldOnTop: boolean; scrollX: boolean };
        const c = (await lp.evaluate(CONTRAST)) as { below3: { ratio: number; text: string }[]; worst: { ratio: number; text: string }[] };
        loginBgs.add(info.bg);
        const ok = info.palette === palette && info.lit > 20 && info.animated && info.fieldOnTop && !info.scrollX && c.below3.length === 0;
        if (!ok) console.log(`  login ${palette}-${mode}-${device}: ${JSON.stringify(info)} lowest contrast ${JSON.stringify(c.worst[0])}`);
        expect(ok, `sign-in ${palette}-${mode} (${device}): themed animated background, form on top and readable (lowest contrast ${c.worst[0]?.ratio})`);
        await lp.screenshot({ path: `${out}/login-${palette}-${mode}-${device}.png`, timeout: 60000 }).catch(() => console.log(`  (screenshot skipped: login-${palette}-${mode}-${device})`));
        await ctx.close();
      }
    }
  }
  expect(loginBgs.size >= PALETTES.length, `sign-in background differs per theme (${loginBgs.size} distinct)`);

  // Reduced motion: animations stop, the network is drawn once (still visible).
  const rctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const rp = await rctx.newPage();
  await rp.goto(`${base}/login`);
  await rp.waitForTimeout(1200);
  const reduced = (await rp.evaluate(`(() => {
    const c = document.querySelector('app-ai-backdrop canvas'); let lit = 0;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4 * 7) if (d[i] > 0) lit++;
    return { anim: [...document.querySelectorAll('app-ai-backdrop *')].filter((e) => getComputedStyle(e).animationName !== 'none').length, lit };
  })()`)) as { anim: number; lit: number };
  expect(reduced.anim === 0 && reduced.lit > 20, `reduced motion: background animations stop and a still network is drawn (${JSON.stringify(reduced)})`);
  await rctx.close();

  const realErrors = errors.filter((e) => !/favicon/i.test(e));
  expect(realErrors.length === 0, `no console errors${realErrors.length ? ': ' + realErrors.slice(0, 3).join(' | ') : ''}`);
  console.log(failures.length ? `\n${failures.length} FAILED:\n${failures.join('\n')}` : '\nALL PASSED');
  await browser.close();
  process.exit(failures.length ? 1 : 0);
})();
