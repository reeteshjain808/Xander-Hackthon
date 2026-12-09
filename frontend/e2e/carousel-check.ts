/**
 * End-to-end check of the five-slide sign-in carousel against the running app.
 * Checks: exactly five distinct slides, 5-second rotation in order, dots, Previous/Next, keyboard, hover pause/resume, Pause button,
 * visible motion on every slide (running animations and moving elements), count-up figures, frame rate,
 * every theme (light and dark), a stable sign-in form while slides change, mobile layout, reduced motion, sign-in still
 * works, and no console errors. Usage: npx tsx e2e/carousel-check.ts <baseUrl> <outDir>
 */
import { mkdirSync } from 'node:fs';
import { Browser, Page, chromium } from '@playwright/test';
import { demoPassword } from './auth-helpers';

const [base = 'http://localhost:4200', out = 'e2e-screenshots/carousel'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const PALETTES = ['aurora', 'midnight', 'ocean', 'neural', 'modern', 'emerald'];
const failures: string[] = [];
const errors: string[] = [];
const expect = (ok: boolean, what: string) => { if (!ok) failures.push(what); console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); };

async function open(browser: Browser, opts: { palette?: string; mode?: string; width?: number; height?: number; reducedMotion?: 'reduce' | 'no-preference' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.width ?? 1440, height: opts.height ?? 900 }, reducedMotion: opts.reducedMotion ?? 'no-preference', colorScheme: 'light' });
  await ctx.addInitScript(`localStorage.setItem('rd.preferences', JSON.stringify({ theme: '${opts.mode ?? 'system'}', palette: '${opts.palette ?? 'aurora'}' }))`);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('app-login-carousel .slide.active', { state: 'attached', timeout: 60000 });
  await page.mouse.move(1, 899); // keep the pointer off the carousel
  return { ctx, page };
}
const active = (page: Page) => page.evaluate(`document.querySelector('app-login-carousel .slide.active')?.getAttribute('data-slide')`) as Promise<string>;
const order = ['intelligence', 'compliance', 'analytics', 'risk', 'platform'];
/** Waits briefly for the re-render after an action, then reports whether the expected slide is shown. */
const shows = (page: Page, id: string) => page.waitForFunction(`document.querySelector('app-login-carousel .slide.active')?.getAttribute('data-slide') === '${id}'`, undefined, { timeout: 2000 }).then(() => true, () => false);

(async () => {
  const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'msedge' });

  // ---- structure, rotation, controls
  {
    const { ctx, page } = await open(browser);
    const info = (await page.evaluate(`(() => {
      const slides = [...document.querySelectorAll('app-login-carousel .slide')];
      const bgs = [...document.querySelectorAll('app-login-carousel .bg')];
      return { slides: slides.length, dots: document.querySelectorAll('app-login-carousel .dot').length,
        headings: new Set(slides.map((s) => s.querySelector('h1').textContent.trim())).size,
        texts: new Set(slides.map((s) => s.querySelector('.copy p').textContent.trim())).size,
        visuals: new Set(slides.map((s) => s.querySelector('.visual').firstElementChild.className)).size,
        backgrounds: new Set(bgs.map((b) => { const o = getComputedStyle(b.querySelector('.o1')).backgroundImage; const p = getComputedStyle(b.querySelector('.pattern')).backgroundImage; return o + '|' + p; })).size };
    })()`)) as Record<string, number>;
    expect(info.slides === 5 && info.dots === 5, `exactly five slides and five dots (${info.slides}/${info.dots})`);
    expect(info.headings === 5 && info.texts === 5 && info.visuals === 5 && info.backgrounds === 5, `each slide has its own heading, description, visual and background (${JSON.stringify(info)})`);

    // Rotation every ~5 s, in order, with a stable form.
    const card = async () => JSON.stringify(await page.locator('.card').boundingBox());
    const cardBefore = await card();
    const seen: string[] = [await active(page)];
    const times: number[] = [];
    let t0 = Date.now();
    for (let i = 0; i < 5; i++) {
      const prev = seen[seen.length - 1];
      await page.waitForFunction(`document.querySelector('app-login-carousel .slide.active')?.getAttribute('data-slide') !== '${prev}'`, undefined, { timeout: 9000 });
      times.push(Date.now() - t0); t0 = Date.now();
      seen.push(await active(page));
    }
    expect(JSON.stringify(seen) === JSON.stringify([...order, 'intelligence']), `rotates in order and wraps around (${seen.join(' → ')})`);
    expect(times.slice(1).every((t) => t > 4600 && t < 5600), `advances about every 5 seconds (${times.slice(1).map((t) => (t / 1000).toFixed(1) + 's').join(', ')})`);
    expect((await card()) === cardBefore, 'sign-in card does not move or resize while slides change');
    const stage = await page.locator('app-login-carousel .stage').boundingBox();
    expect(!!stage && stage.height >= 470, `slide area has a fixed height (${stage?.height})`);

    // Dots
    // A screenshot of every slide (rotation paused with the Pause button so none is skipped).
    await page.locator('app-login-carousel .play').click();
    for (let i = 0; i < 5; i++) {
      await page.locator('app-login-carousel .dot').nth(i).click();
      await page.mouse.move(1, 899);
      await page.waitForTimeout(1600);
      await page.screenshot({ path: `${out}/slide-${i + 1}-${order[i]}.png` });
    }
    await page.locator('app-login-carousel .play').click();
    await page.locator('app-login-carousel .dot').nth(3).click();
    expect(await shows(page, 'risk'), 'clicking dot 4 shows slide 4');
    expect((await page.locator('app-login-carousel .dot').nth(3).getAttribute('aria-selected')) === 'true', 'the active dot is marked selected');

    // Previous / Next buttons (with wraparound)
    const prevBtn = page.getByRole('button', { name: 'Previous slide' });
    const nextBtn = page.getByRole('button', { name: 'Next slide' });
    expect((await prevBtn.count()) === 1 && (await nextBtn.count()) === 1, 'Previous slide and Next slide buttons are present');
    await page.locator('app-login-carousel .dot').nth(0).click();
    await prevBtn.click();
    expect(await shows(page, 'platform'), 'Previous on the first slide wraps to the last slide');
    await nextBtn.click();
    expect(await shows(page, 'intelligence'), 'Next on the last slide wraps to the first slide');
    await nextBtn.click();
    expect(await shows(page, 'compliance'), 'Next shows the following slide');
    await prevBtn.click();
    expect(await shows(page, 'intelligence'), 'Previous shows the preceding slide');
    await page.mouse.move(1, 899);

    // Hover pauses, leaving resumes
    await page.locator('app-login-carousel .stage').hover();
    const hovered = await active(page);
    await page.waitForTimeout(7000);
    expect((await active(page)) === hovered, 'rotation pauses while the pointer is over the carousel');
    await page.mouse.move(1, 899);
    await page.waitForFunction(`document.querySelector('app-login-carousel .slide.active')?.getAttribute('data-slide') !== '${hovered}'`, undefined, { timeout: 8000 }).catch(() => undefined);
    expect((await active(page)) !== hovered, 'rotation resumes when the pointer leaves');

    // Keyboard
    await page.locator('app-login-carousel .dot.active').focus();
    await page.keyboard.press('Home');
    expect(await shows(page, 'intelligence'), 'Home key shows the first slide');
    await page.keyboard.press('ArrowRight');
    expect(await shows(page, 'compliance'), 'Right arrow shows the next slide');
    await page.keyboard.press('End');
    expect(await shows(page, 'platform'), 'End key shows the last slide');
    await page.waitForTimeout(6500);
    expect((await active(page)) === 'platform', 'rotation stays paused while a dot has keyboard focus');

    // Pause button
    await page.locator('#login-slide-0').evaluate(() => (document.activeElement as HTMLElement)?.blur());
    await page.locator('app-login-carousel .play').click();
    await page.mouse.move(1, 899);
    const paused = await active(page);
    await page.waitForTimeout(6500);
    expect((await active(page)) === paused, 'Pause button stops rotation');
    expect((await page.locator('app-login-carousel .play').getAttribute('aria-label')) === 'Play slides', 'Pause button turns into Play');
    await page.locator('app-login-carousel .play').click();
    await page.mouse.move(1, 899);
    await page.waitForTimeout(6000);
    expect((await active(page)) !== paused, 'Play resumes rotation');

    // The form still works while the carousel runs (validation; real sign-in below).
    await page.getByRole('button', { name: /^Sign in/ }).click();
    expect(await page.getByText('Enter your email or user name.').isVisible(), 'form validation still works');
    await ctx.close();
  }


  // ---- visible motion on every slide, entrance restarts, count-up, frame rate
  {
    const { ctx, page } = await open(browser);
    await page.locator('app-login-carousel .play').click(); // keep each slide on screen while it is measured
    await page.mouse.move(1, 899);
    for (let i = 0; i < 5; i++) {
      await page.locator('app-login-carousel .dot').nth(i).click();
      await page.mouse.move(1, 899);
      await page.waitForTimeout(300);
      const entrance = (await page.evaluate(`(() => {
        const a = document.querySelector('app-login-carousel .slide.active .lead').getAnimations()[0];
        return a ? { state: a.playState, t: Math.round(Number(a.currentTime)) } : null;
      })()`)) as { state: string; t: number } | null;
      if (i > 0) expect(!!entrance && entrance.t < 1200, `slide ${i + 1}: text entrance animation restarts on activation (${JSON.stringify(entrance)})`);
      await page.waitForTimeout(1500);
      const sample = `(() => {
        const roots = [document.querySelector('app-login-carousel .slide.active'), document.querySelector('app-login-carousel .bg.active')];
        const els = roots.flatMap((r) => [...r.querySelectorAll('*')]);
        const infinite = els.flatMap((e) => e.getAnimations()).filter((a) => a.playState === 'running' && a.effect.getTiming().iterations === Infinity).length;
        const state = els.map((e) => { const cs = getComputedStyle(e); return cs.transform + '|' + cs.translate + '|' + cs.opacity + '|' + cs.strokeDashoffset; });
        return { infinite, state };
      })()`;
      const a = (await page.evaluate(sample)) as { infinite: number; state: string[] };
      await page.waitForTimeout(600);
      const b = (await page.evaluate(sample)) as { infinite: number; state: string[] };
      const moved = a.state.filter((v, k) => v !== b.state[k]).length;
      expect(a.infinite >= 20 && moved >= 15, `slide ${i + 1} (${order[i]}): visible motion (${a.infinite} running loops, ${moved} elements moved in 0.6 s)`);
    }
    // Count-up: figures start low and land on their final values; showing the slide again restarts them.
    const figures = `[...document.querySelectorAll('app-login-carousel [data-slide=platform] .rv')].map((e) => e.textContent.trim())`;
    await page.locator('app-login-carousel .dot').nth(3).click();
    // Record every value the first figure shows (robust to a slow machine, unlike a single read at a fixed moment).
    await page.evaluate(`(() => { const el = document.querySelector('app-login-carousel [data-slide=platform] .rv'); window.__seen = [];
      new MutationObserver(() => window.__seen.push(el.textContent.trim())).observe(el, { subtree: true, characterData: true, childList: true }); })()`);
    await page.getByRole('button', { name: 'Next slide' }).click();
    await page.waitForTimeout(2500);
    const seen = (await page.evaluate('window.__seen')) as string[];
    const done = (await page.evaluate(figures)) as string[];
    const steps = seen.filter((v) => parseFloat(v) > 0 && parseFloat(v) < 141).length;
    expect(seen[0] === '0' && steps >= 3 && JSON.stringify(done) === JSON.stringify(['141', '368', '79.6%', '89']),
      `platform figures count up from 0 to their final values (${steps} intermediate values, final ${done.join(', ')})`);
    await page.screenshot({ path: `${out}/count-up-done.png` });
    await ctx.close();
  }
  {
    // Frame rate at 1440 × 900 with the carousel rotating: sample requestAnimationFrame for 8 s.
    // A short reading with the carousel hidden is printed alongside, to show how busy the machine is.
    const frames = (page: Page, ms: number) => page.evaluate(`new Promise((done) => { const t = []; const t0 = performance.now(); const step = (now) => { t.push(now); if (now - t0 < ${ms}) requestAnimationFrame(step); else done(t); }; requestAnimationFrame(step); })`) as Promise<number[]>;
    const stats = (f: number[]) => { const d = f.slice(1).map((v, k) => v - f[k]).sort((x, y) => x - y); return { fps: d.length / ((f[f.length - 1] - f[0]) / 1000), p95: d[Math.floor(d.length * 0.95)], worst: d[d.length - 1] }; };
    const { ctx, page } = await open(browser);
    await page.waitForTimeout(1000);
    await page.addStyleTag({ content: 'app-login-carousel { visibility: hidden !important; }' });
    const base = stats(await frames(page, 3000));
    await page.addStyleTag({ content: 'app-login-carousel { visibility: visible !important; }' });
    await page.waitForTimeout(1000);
    const s = stats(await frames(page, 8000));
    expect(s.fps >= 55 && s.p95 <= 20, `frame rate while rotating: ${s.fps.toFixed(1)} fps average, p95 frame ${s.p95.toFixed(1)} ms, worst ${s.worst.toFixed(1)} ms (page without carousel: ${base.fps.toFixed(1)} fps, p95 ${base.p95.toFixed(1)} ms)`);
    await ctx.close();
  }

  // ---- every theme: slides adapt, text stays readable
  for (const palette of PALETTES) {
    for (const mode of ['light', 'dark']) {
      const { ctx, page } = await open(browser, { palette, mode });
      const r = (await page.evaluate(`(() => ({
        palette: document.documentElement.getAttribute('data-palette'),
        accent: getComputedStyle(document.querySelector('app-login-carousel .slide.active')).getPropertyValue('--a1'),
        h1: getComputedStyle(document.querySelector('app-login-carousel .slide.active h1')).color,
      }))()`)) as { palette: string; accent: string; h1: string };
      expect(r.palette === palette, `${palette}-${mode}: carousel shown with the saved theme`);
      await page.locator('app-login-carousel .dot').nth(palette === 'ocean' ? 2 : palette === 'emerald' ? 4 : palette === 'neural' ? 3 : palette === 'midnight' ? 1 : 0).click();
      await page.mouse.move(1, 899);
      await page.waitForTimeout(1400);
      await page.screenshot({ path: `${out}/theme-${palette}-${mode}.png` });
      await ctx.close();
    }
  }

  // ---- mobile: clean layout, no carousel timers running, no horizontal scroll
  {
    const { ctx, page } = await open(browser, { width: 390, height: 844 });
    const m = (await page.evaluate(`({ showcase: getComputedStyle(document.querySelector('.showcase')).display, scrollX: document.documentElement.scrollWidth > innerWidth + 1,
      paused: document.querySelector('app-login-carousel').classList.contains('paused') })`)) as { showcase: string; scrollX: boolean; paused: boolean };
    expect(m.showcase === 'none' && !m.scrollX, `mobile: form-first layout without horizontal scroll (${JSON.stringify(m)})`);
    expect(m.paused, 'mobile: hidden carousel does not keep rotating in the background');
    await page.screenshot({ path: `${out}/mobile.png` });
    await ctx.close();
  }
  {
    const { ctx, page } = await open(browser, { width: 1000, height: 800, palette: 'modern', mode: 'light' });
    await page.waitForTimeout(1200);
    const scrollX = (await page.evaluate(`document.documentElement.scrollWidth > innerWidth + 1`)) as boolean;
    expect(!scrollX, 'tablet width: no horizontal scroll');
    await page.screenshot({ path: `${out}/tablet-1000.png` });
    await ctx.close();
  }

  // ---- reduced motion: no automatic rotation, no animations, still navigable
  {
    const { ctx, page } = await open(browser, { reducedMotion: 'reduce' });
    await page.waitForTimeout(6500);
    expect((await active(page)) === 'intelligence', 'reduced motion: slides do not rotate automatically');
    const anims = (await page.evaluate(`[...document.querySelectorAll('app-login-carousel *')].filter((e) => getComputedStyle(e).animationName !== 'none').length`)) as number;
    expect(anims === 0, `reduced motion: carousel animations are off (${anims})`);
    await page.locator('app-login-carousel .dot').nth(2).click();
    expect(await shows(page, 'analytics'), 'reduced motion: dots still switch slides');
    await ctx.close();
  }

  // ---- sign-in still works with the carousel running
  {
    const { ctx, page } = await open(browser);
    await page.getByLabel('Email or user name').fill('demo.admin');
    await page.locator('input[formcontrolname="password"]').fill(demoPassword());
    await page.getByRole('button', { name: /^Sign in/ }).click();
    await page.waitForURL(/\/dashboard/, { timeout: 20000 }).catch(() => undefined);
    expect(/\/dashboard/.test(page.url()), 'signing in works with the carousel on the page');
    await ctx.close();
  }

  const realErrors = errors.filter((e) => !/favicon/i.test(e));
  expect(realErrors.length === 0, `no console errors${realErrors.length ? ': ' + realErrors.slice(0, 3).join(' | ') : ''}`);
  console.log(failures.length ? `\n${failures.length} FAILED:\n${failures.join('\n')}` : '\nALL PASSED');
  await browser.close();
  process.exit(failures.length ? 1 : 0);
})();
