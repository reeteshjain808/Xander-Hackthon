/**
 * Records the project demo video from the REAL running application (no mock data, no fake screens).
 * Frames come from the Chromium screencast (sharp 1920x1080), then ffmpeg encodes them to H.264 MP4.
 *
 * Captions and pacing follow the narration: each line's caption appears when its audio starts, the next step waits
 * until the line has been spoken, and the start time of every line is written to cues.json for the audio mix.
 *
 * Usage: npx tsx e2e/deliverables/record-demo.ts <baseUrl> <workDir> <narrationDir>
 *   <narrationDir> holds <id>.wav and durations.json from Project_Deliverables/tools/tts (lines in narration.json)
 *   writes <workDir>/frames/*.jpg, <workDir>/frames.txt (ffmpeg concat list), <workDir>/cues.json and <workDir>/downloads/*
 */
import { chromium, Locator, Page } from '@playwright/test';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { demoPassword } from '../auth-helpers';

const base = (process.argv[2] ?? 'http://localhost:5200').replace(/\/$/, '');
const work = process.argv[3] ?? 'demo-work';
const narrationDir = process.argv[4] ?? `${work}/narration`;
type Line = { id: string; label: string; caption: string; speech: string };
const LINES: Line[] = JSON.parse(readFileSync(process.env['NARRATION_JSON'] ?? 'e2e/deliverables/narration.json', 'utf8'));
const DUR: Record<string, number> = JSON.parse(readFileSync(`${narrationDir}/durations.json`, 'utf8'));
rmSync(`${work}/frames`, { recursive: true, force: true });
mkdirSync(`${work}/frames`, { recursive: true });
mkdirSync(`${work}/downloads`, { recursive: true });

// Caption + visible cursor overlay, injected into every document (plain string: no bundler helpers in the page).
const OVERLAY = `
(() => {
  const install = () => {
    if (document.getElementById('__demo_cap')) return;
    const st = document.createElement('style');
    st.textContent = '#__demo_cap{position:fixed;left:50%;bottom:34px;transform:translateX(-50%) translateY(12px);max-width:78%;z-index:2147483647;' +
      'background:rgba(20,16,56,.92);color:#fff;font:500 21px/1.35 "Segoe UI",Calibri,sans-serif;padding:14px 26px;border-radius:14px;' +
      'box-shadow:0 10px 30px rgba(0,0,0,.35);opacity:0;transition:opacity .35s,transform .35s;pointer-events:none;text-align:center}' +
      '#__demo_cap.show{opacity:1;transform:translateX(-50%) translateY(0)}#__demo_cap b{color:#c4b5fd;font-weight:700;margin-right:10px}' +
      '#__demo_cur{position:fixed;left:0;top:0;width:26px;height:26px;z-index:2147483647;pointer-events:none;transition:transform .05s linear}' +
      '#__demo_cur .ring{position:absolute;left:-14px;top:-14px;width:28px;height:28px;border-radius:50%;border:3px solid #7c3aed;opacity:0}' +
      '#__demo_cur.click .ring{animation:__r .45s ease-out}@keyframes __r{from{opacity:.9;transform:scale(.4)}to{opacity:0;transform:scale(1.6)}}';
    document.head.appendChild(st);
    const cap = document.createElement('div'); cap.id = '__demo_cap'; document.body.appendChild(cap);
    const cur = document.createElement('div'); cur.id = '__demo_cur';
    cur.innerHTML = '<div class="ring"></div><svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l16 10-7 1.5L9.5 21z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.body.appendChild(cur);
    const pos = window.__demoPos || { x: -50, y: -50 };
    cur.style.transform = 'translate(' + pos.x + 'px,' + pos.y + 'px)';
    addEventListener('mousemove', (e) => { window.__demoPos = { x: e.clientX, y: e.clientY }; cur.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)'; }, true);
    addEventListener('mousedown', () => { cur.classList.remove('click'); void cur.offsetWidth; cur.classList.add('click'); }, true);
  };
  window.__caption = (label, text) => {
    install();
    const c = document.getElementById('__demo_cap');
    if (!text) { c.classList.remove('show'); return; }
    c.innerHTML = (label ? '<b>' + label + '</b>' : '') + text;
    c.classList.add('show');
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', install); else install();
})();`;

const CARD = (title: string, sub: string, lines: string[]) => `<!doctype html><html><head><style>
  html,body{margin:0;height:100%;background:#1e1b4b;font-family:"Segoe UI",Calibri,sans-serif;color:#fff;overflow:hidden}
  .wrap{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;padding:0 140px;
    background:radial-gradient(1200px 600px at 85% 20%,rgba(124,58,237,.45),transparent 60%),radial-gradient(900px 500px at 10% 90%,rgba(34,211,238,.18),transparent 60%)}
  h1{font-size:84px;margin:0 0 10px;letter-spacing:-1px;opacity:0;animation:in .8s .1s forwards}
  h2{font-size:40px;font-weight:500;margin:0 0 44px;color:#c4b5fd;opacity:0;animation:in .8s .5s forwards}
  li{font-size:28px;margin:14px 0;color:#e0e7ff;opacity:0;list-style:none;animation:in .6s forwards}
  li:before{content:"";display:inline-block;width:12px;height:12px;border-radius:50%;background:#22d3ee;margin-right:18px;vertical-align:middle}
  .tag{position:absolute;bottom:60px;left:140px;font-size:22px;color:#a5b4fc;opacity:0;animation:in .8s 1.6s forwards}
  @keyframes in{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
</style></head><body><div class="wrap"><h1>${title}</h1><h2>${sub}</h2><ul style="padding:0;margin:0">
${lines.map((l, i) => `<li style="animation-delay:${0.9 + i * 0.25}s">${l}</li>`).join('')}</ul>
<div class="tag">Recorded from the running application · demo dataset</div></div></body></html>`;

let mouse = { x: 800, y: 450 };
async function moveTo(page: Page, target: Locator | { x: number; y: number }, steps = 22) {
  let x: number, y: number;
  if ('x' in target) ({ x, y } = target);
  else {
    await target.scrollIntoViewIfNeeded();
    const b = (await target.boundingBox())!;
    x = b.x + b.width / 2; y = b.y + b.height / 2;
  }
  await page.mouse.move(x, y, { steps });
  mouse = { x, y };
}
async function click(page: Page, target: Locator, pause = 350) {
  await moveTo(page, target);
  await page.waitForTimeout(pause);
  await page.mouse.down(); await page.mouse.up();
}
const caption = (page: Page, label: string, text?: string) => page.evaluate(`window.__caption(${JSON.stringify(label)}, ${JSON.stringify(text ?? '')})`);
const wait = (page: Page, ms: number) => page.waitForTimeout(ms);
async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.locator('mat-progress-bar').first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => undefined);
}
async function scrollBy(page: Page, dy: number, steps = 12) {
  for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, dy / steps); await page.waitForTimeout(35); }
}

(async () => {
  const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'msedge' });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.2, acceptDownloads: true, colorScheme: 'light' });
  await ctx.addInitScript({ content: OVERLAY });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  // ---- screencast capture ----
  const cdp = await ctx.newCDPSession(page);
  const frames: { file: string; t: number }[] = [];
  cdp.on('Page.screencastFrame', async (f: { data: string; sessionId: number; metadata: { timestamp: number } }) => {
    const file = `${String(frames.length).padStart(6, '0')}.jpg`;
    writeFileSync(`${work}/frames/${file}`, Buffer.from(f.data, 'base64'));
    frames.push({ file, t: f.metadata.timestamp });
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined);
  });
  const start = () => cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  const downloads: string[] = [];
  let lastFile = '';
  async function download(menuItem: string) {
    await click(page, page.locator('app-export-menu button').first());
    await wait(page, 700);
    const item = page.getByRole('menuitem', { name: menuItem, exact: true });
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), click(page, item, 450)]);
    const target = `${work}/downloads/${dl.suggestedFilename()}`;
    await dl.saveAs(target);
    const kb = Math.max(1, Math.round(statSync(target).size / 1024));
    downloads.push(`${dl.suggestedFilename()} (${kb} KB)`);
    lastFile = `${dl.suggestedFilename()} · ${kb} KB`;
  }

  // ---- narration: caption + audio cue; the next line waits until this one has been spoken ----
  const GAP = 0.35;
  let busyUntil = 0;
  const cues: { id: string; at: number }[] = [];
  const now = () => Date.now() / 1000;
  async function idle(extra = 0) {
    const ms = (busyUntil + GAP + extra - now()) * 1000;
    if (ms > 0) await page.waitForTimeout(ms);
  }
  async function narrate(id: string) {
    const line = LINES.find((l) => l.id === id)!;
    if (DUR[id] === undefined) throw new Error('no audio for ' + id);
    await idle();
    if (line.caption) await caption(page, line.label, line.caption.replace('{file}', lastFile)); else await caption(page, '');
    cues.push({ id, at: now() });
    busyUntil = now() + DUR[id];
  }

  // ===== 1. Introduction =====
  await page.setContent(CARD('Insight Reports', 'AI-Powered Insurance Reporting Dashboard', [
    'Four insurance reports built on the existing business rules',
    'Interactive analytics with drill-down to the records',
    'AI assistant, AI analysis and voice search',
    'Secure sign-in and Excel / PDF / CSV downloads',
  ]));
  await start();
  await wait(page, 700);
  await narrate('intro');
  await idle(0.6);

  // ===== 2. Login =====
  await page.goto(`${base}/login`);
  await settle(page);
  await wait(page, 600);
  await narrate('login1');
  await wait(page, 1800);
  await click(page, page.getByLabel('Email or user name'));
  await page.getByLabel('Email or user name').pressSequentially('demo.admin', { delay: 70 });
  await click(page, page.locator('input[formcontrolname="password"]'));
  await page.locator('input[formcontrolname="password"]').pressSequentially(demoPassword(), { delay: 70 });
  await narrate('login2');
  await idle(-1.2);
  await click(page, page.getByRole('button', { name: /^Sign in/ }));
  await page.waitForURL(/\/dashboard/);
  await page.locator('button.kcard').first().waitFor();
  await settle(page);

  // ===== 3. Dashboard =====
  await narrate('dash1');
  for (const n of [0, 1, 2, 3, 4]) { await moveTo(page, page.locator('button.kcard').nth(n), 14); await wait(page, 650); }
  await narrate('dash2');
  await moveTo(page, { x: 1000, y: 600 });
  await scrollBy(page, 520); await wait(page, 1600);
  await scrollBy(page, 480);
  await idle(0.4);
  await scrollBy(page, -1000, 10); await wait(page, 500);

  // ===== 4. Four reports =====
  await narrate('rep1');
  await click(page, page.locator('button.kcard').first());
  await page.locator('h1', { hasText: 'Insurance Default Report' }).waitFor(); await settle(page);
  await wait(page, 1200); // the card opens the filtered Report Data tab
  await click(page, page.getByRole('tab', { name: /Overview/ }));
  await page.locator('app-analytics-chart canvas').first().waitFor(); await settle(page);
  await wait(page, 1200);
  await moveTo(page, { x: 1100, y: 650 }); await scrollBy(page, 560);
  await idle(0.8);
  await scrollBy(page, -560, 8); await wait(page, 400);

  await narrate('rep2a');
  await click(page, page.locator('nav a.nav-item', { hasText: 'Active Account' }));
  await page.locator('app-analytics-chart canvas').first().waitFor(); await settle(page);
  await idle(0.3);
  await click(page, page.getByRole('tab', { name: /Report Data/ }));
  await page.locator('app-report-grid tbody tr').first().waitFor(); await settle(page);
  await narrate('rep2b');
  await wait(page, 1400);
  await click(page, page.locator('app-report-grid thead th', { hasText: 'Business Unit' }).locator('button.th-btn'));
  await settle(page);
  await idle(0.5);

  await narrate('rep3');
  await click(page, page.locator('nav a.nav-item', { hasText: 'Compliance' }));
  await page.getByRole('tab', { name: /Overview/ }).waitFor();
  if ((await page.getByRole('tab', { name: /Overview/ }).getAttribute('aria-selected')) !== 'true') await click(page, page.getByRole('tab', { name: /Overview/ }));
  const donut = page.locator('app-analytics-chart', { hasText: 'Compliance distribution' }).locator('canvas');
  await donut.waitFor(); await settle(page);
  await wait(page, 1200);
  await moveTo(page, { x: 1000, y: 640 }); await scrollBy(page, 380);
  await narrate('drill');
  await wait(page, 1000);
  const box = (await donut.boundingBox())!;
  const cx = box.x + box.width * 0.35, cy = box.y + box.height / 2, r = Math.min(box.width * 0.35, box.height / 2) * 0.82;
  for (const angle of [0, 1.2, 2.4, 3.6, 4.8]) {
    await moveTo(page, { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) }, 16);
    await page.mouse.down(); await page.mouse.up();
    await wait(page, 500);
    if ((await page.getByRole('tab', { name: /Report Data/ }).getAttribute('aria-selected')) === 'true') break;
  }
  await page.locator('.filter-chip').first().waitFor(); await settle(page);
  await idle(1.2);

  await narrate('rep4');
  await click(page, page.locator('nav a.nav-item', { hasText: 'Waived Deficiency' }));
  await page.locator('app-report-kpi').first().waitFor(); await settle(page);
  await narrate('filter');
  await click(page, page.locator('mat-form-field', { hasText: 'Business unit' }).locator('mat-select'));
  await wait(page, 600);
  await click(page, page.getByRole('option', { name: 'Construction Services' }));
  await page.locator('.filter-chip').first().waitFor(); await settle(page);
  await idle(0.8);

  // ===== 5. AI features =====
  await narrate('ai1');
  await click(page, page.getByRole('tab', { name: /AI Analysis/ }));
  await page.getByText('Executive summary').waitFor(); await settle(page);
  await idle(0.8);

  await narrate('ai2');
  const ask = page.locator('input[name="ask"]');
  await click(page, ask);
  await ask.pressSequentially('Find non-compliant vendors', { delay: 55 });
  await page.keyboard.press('Enter');
  await page.locator('app-ai-result').last().getByText('Compliance Status is Non-Compliant').first().waitFor({ timeout: 30_000 });
  await settle(page);
  await idle(0.8);
  await narrate('ai3');
  const q = page.getByLabel('Your question');
  await click(page, q);
  await q.pressSequentially('only the ones in Construction Services', { delay: 50 });
  await click(page, page.getByRole('button', { name: 'Ask' }));
  await page.locator('app-ai-result').last().getByText('Business Unit is Construction Services').first().waitFor({ timeout: 30_000 });
  await settle(page);
  await idle(1.5);

  await narrate('voice');
  await click(page, page.locator('header a[aria-label="Voice search"]'));
  const recognised = page.getByLabel('Recognised text (editable)');
  await recognised.waitFor(); await wait(page, 1500);
  await click(page, recognised);
  await recognised.pressSequentially('show all waived deficiencies', { delay: 55 });
  await click(page, page.getByRole('button', { name: 'Search with AI' }));
  await page.locator('app-ai-result').first().waitFor({ timeout: 30_000 }); await settle(page);
  await idle(1.2);

  // ===== 6. Downloads =====
  await narrate('dl1');
  await click(page, page.locator('nav a.nav-item', { hasText: 'Compliance' }));
  await page.locator('app-report-kpi').first().waitFor(); await settle(page);
  if (await page.getByRole('button', { name: 'Clear all' }).isVisible().catch(() => false)) { await click(page, page.getByRole('button', { name: 'Clear all' })); await settle(page); }
  await idle();
  await download('Excel (.xlsx)');
  await narrate('dl2'); await idle(0.8);
  await download('Analytics PDF');
  await narrate('dl3'); await idle(0.6);
  await download('CSV');
  await narrate('dl4'); await idle(0.8);
  await caption(page, '');

  // ===== 7. Conclusion =====
  await page.setContent(CARD('Insight Reports', 'From legacy insurance data to answers people can act on', [
    'Four focused reports with consistent filters and drill-down',
    'Plain-English and voice questions become validated queries',
    'Every figure traced to database rows; exports match the screen',
    'Secure sign-in, packaged for IIS',
  ]));
  await wait(page, 900);
  await narrate('outro');
  await idle(1.2);

  await cdp.send('Page.stopScreencast');
  // Frames can arrive slightly out of order: order them by their own timestamps so video time equals real time.
  frames.sort((a, b) => a.t - b.t);
  // ffmpeg concat list: each frame shown until the next one arrived
  const lines: string[] = [];
  for (let i = 0; i < frames.length; i++) {
    const d = i + 1 < frames.length ? Math.max(0.001, frames[i + 1].t - frames[i].t) : 1.0;
    lines.push(`file 'frames/${frames[i].file}'`, `duration ${d.toFixed(4)}`);
  }
  lines.push(`file 'frames/${frames[frames.length - 1].file}'`);
  writeFileSync(`${work}/frames.txt`, lines.join('\n'));
  // audio cues relative to the first video frame (screencast timestamps are wall-clock seconds)
  const t0 = frames[0].t;
  writeFileSync(`${work}/cues.json`, JSON.stringify(cues.map((c) => ({ id: c.id, offset: +(c.at - t0).toFixed(3), duration: DUR[c.id] })), null, 2));
  const total = frames[frames.length - 1].t - t0 + 1;
  console.log(`frames: ${frames.length}, duration: ${total.toFixed(1)}s, narration lines: ${cues.length}, first cue at ${(cues[0].at - t0).toFixed(2)}s`);
  console.log('downloads:', downloads.join(' | '));
  console.log('console errors:', errors.length ? errors : 'none');
  await browser.close();
})();
