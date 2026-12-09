/* Builds Insurance_AI_Dashboard_Presentation.pptx from real screenshots and live API data.
   Usage: node build-deck.js <deliverablesDir>
   Reads <dir>/screenshots/*.png and <dir>/screenshots/live-data.json. */
const path = require('path');
const pptxgen = require('pptxgenjs');
const { applyTheme } = require('./apply_theme.js');

const DIR = process.argv[2];
const SHOTS = path.join(DIR, 'screenshots');
const OUT = path.join(DIR, 'Insurance_AI_Dashboard_Presentation.pptx');
const D = require(path.join(SHOTS, 'live-data.json'));

const THEME = {
  name: 'Insight Reports',
  headFontFace: 'Calibri',
  bodyFontFace: 'Calibri',
  colors: {
    dk1: '1F2937', lt1: 'FFFFFF', dk2: '1E1B4B', lt2: 'F5F3FF',
    accent1: '6D28D9', accent2: '0D9488', accent3: 'E11D48', accent4: 'D97706', accent5: '2563EB', accent6: '64748B',
    hlink: '6D28D9', folHlink: '7C3AED',
  },
};
const HEX = THEME.colors;
const MUTED = '64748B';

const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
pres.title = 'Insight Reports - AI-Powered Insurance Reporting Dashboard';
pres.subject = 'Project presentation';
pres.author = 'Insight Reports project team';
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
const C = pres.SchemeColor;
const SW = 13.333, SH = 7.5;

// ---------- layout checks (no renderer available here: verify geometry and estimated text fit while building) ----------
const problems = [];
function inBounds(name, x, y, w, h) {
  if (x < 0 || y < 0 || x + w > SW + 0.001 || y + h > SH + 0.001) problems.push(`${name}: outside slide (${x},${y},${w},${h})`);
}
function textLines(text, w, size) {
  const charsPerLine = Math.max(1, Math.floor(((w - 0.2) * 72) / (size * 0.5))); // Calibri avg glyph ~0.5em, + margin slack
  return String(text).split('\n').reduce((n, p) => n + Math.max(1, Math.ceil(p.length / charsPerLine)), 0);
}
function fits(name, text, w, h, size, spacing = 1.2) {
  const need = (textLines(text, w, size) * size * spacing) / 72 + 0.1;
  if (need > h + 0.02) problems.push(`${name}: text needs ~${need.toFixed(2)}in, box is ${h}in`);
}

// ---------- layouts ----------
pres.defineSlideMaster({
  title: 'DARK_TITLE',
  background: { color: HEX.dk2 },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: 0.8, y: 1.55, w: 6.6, h: 1.3, fontSize: 54, bold: true, color: C.background1, valign: 'bottom', margin: 0 }, text: '' } },
    { placeholder: { options: { name: 'body', type: 'body', x: 0.8, y: 2.95, w: 6.6, h: 0.9, fontSize: 26, color: C.background2, valign: 'top', margin: 0 }, text: '' } },
  ],
});
pres.defineSlideMaster({
  title: 'CONTENT',
  background: { color: 'FFFFFF' },
  margin: [0.5, 0.6, 0.6, 0.6],
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: 0.6, y: 0.3, w: 12.13, h: 0.8, fontSize: 36, bold: true, color: C.text2, valign: 'middle', margin: 0 }, text: '' } },
    { text: { text: 'Insight Reports · AI-Powered Insurance Reporting Dashboard', options: { x: 0.6, y: 7.0, w: 8, h: 0.3, fontSize: 10, color: MUTED, margin: 0 } } },
  ],
  slideNumber: { x: 12.23, y: 7.0, w: 0.5, h: 0.3, fontSize: 10, color: MUTED, align: 'right' },
});

// ---------- helpers ----------
function shot(slide, file, x, y, w, name) {
  const h = (w * 9) / 16;
  inBounds(name, x, y, w, h);
  slide.addImage({ path: path.join(SHOTS, file), x, y, w, h, objectName: name, altText: name,
    shadow: { type: 'outer', blur: 10, offset: 3, angle: 90, color: '000000', opacity: 0.22 } });
  return h;
}
function text(slide, str, o) {
  inBounds(o.name || str.slice(0, 30), o.x, o.y, o.w, o.h);
  if (!o.noFit) fits(o.name || str.slice(0, 30), str, o.w, o.h, o.fontSize || 14);
  const { name, noFit, ...rest } = o;
  slide.addText(str, { isTextBox: true, margin: 0, valign: 'top', fontSize: 14, color: C.text1, objectName: name, ...rest });
}
function caption(slide, str, x, y, w, color) {
  text(slide, str, { x, y, w, h: 0.3, fontSize: 11, color: color || MUTED, italic: true, name: 'caption' });
}
function card(slide, x, y, w, h, fill, name) {
  inBounds(name, x, y, w, h);
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.08, fill: { color: fill || C.background2 }, line: { type: 'none' }, objectName: name });
}
function badge(slide, n, x, y, d, fill) {
  slide.addShape(pres.shapes.OVAL, { x, y, w: d, h: d, fill: { color: fill || C.accent1 }, line: { type: 'none' }, objectName: `step ${n}` });
  slide.addText(String(n), { isTextBox: true, x, y, w: d, h: d, align: 'center', valign: 'middle', fontSize: Math.round(d * 30), bold: true, color: C.background1, margin: 0 });
}
function step(slide, n, x, y, w, head, body, opts = {}) {
  const d = opts.d || 0.5;
  badge(slide, n, x, y, d, opts.fill);
  text(slide, head, { x: x + d + 0.2, y: y - 0.02, w: w - d - 0.2, h: 0.38, fontSize: opts.headSize || 16, bold: true, color: C.text2, name: `step ${n} head` });
  text(slide, body, { x: x + d + 0.2, y: y + 0.36, w: w - d - 0.2, h: opts.bodyH || 0.6, fontSize: opts.bodySize || 13, color: C.text1, name: `step ${n} body` });
}
function stat(slide, x, y, w, h, value, label, color, valueSize) {
  card(slide, x, y, w, h, C.background2, `stat ${label}`);
  const vh = ((valueSize || 30) * 1.2) / 72 + 0.12;
  text(slide, value, { x: x + 0.2, y: y + 0.1, w: w - 0.4, h: vh, fontSize: valueSize || 30, bold: true, color: color || C.accent1, name: `stat value ${label}`, valign: 'middle' });
  text(slide, label, { x: x + 0.2, y: y + 0.12 + vh, w: w - 0.4, h: h - vh - 0.2, fontSize: 12, color: C.text1, name: `stat label ${label}` });
}
function contentSlide(section, title, notes) {
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: section });
  s.addText(title, { placeholder: 'title' });
  if (notes) s.addNotes(notes);
  return s;
}
const fmt = (n) => Number(n).toLocaleString('en-US');
const kpi = (analytics, label) => analytics.kpis.find((k) => k.label === label).value;
const card$ = Object.fromEntries(D.dashboard.cards.map((c) => [c.label, c.value]));

// ======================= 1. Title =======================
pres.addSection({ title: 'Introduction' });
{
  const s = pres.addSlide({ masterName: 'DARK_TITLE', sectionTitle: 'Introduction' });
  s.addText('Insight Reports', { placeholder: 'title' });
  s.addText('AI-Powered Insurance Reporting Dashboard', { placeholder: 'body' });
  text(s, 'Four insurance reports, interactive analytics, an AI assistant with voice search and secure sign-in, built on Angular, ASP.NET Core and SQL Server.',
    { x: 0.8, y: 4.15, w: 6.2, h: 1.35, fontSize: 17, color: 'C4B5FD', name: 'tagline' });
  text(s, 'Project presentation · November 2026', { x: 0.8, y: 6.55, w: 6.2, h: 0.35, fontSize: 13, color: 'A5B4FC', name: 'date' });
  shot(s, '01-login.png', 7.75, 1.7, 4.98, 'Login page screenshot');
  caption(s, 'The AI-powered sign-in page of the running application', 7.75, 4.62, 4.98, 'A5B4FC');
  s.addNotes('Insight Reports turns the legacy insurance data into four focused reports with analytics and an AI assistant. All screenshots in this deck are from the running application; figures come from its seeded demo dataset.');
}

// ======================= 2. Objectives =======================
{
  const s = contentSlide('Introduction', 'What we set out to build',
    'Four objectives drove the project. The numbers on the right are facts about the delivered system: the four reports, the size of the demo dataset, the export formats and the automated test suite.');
  const rows = [
    ['Four focused insurance reports', 'Insurance Default, Active Account, Compliance and Waived Deficiency, using the existing business rules.'],
    ['Make the numbers explorable', 'KPIs, charts and drill-down on every report, with filters that update every view at once.'],
    ['Let people ask in plain English', 'AI assistant, voice search and AI analysis; answers come only from validated database queries.'],
    ['Ship it securely', 'Real sign-in with hashed passwords, protected routes and a deployable IIS package.'],
  ];
  rows.forEach(([h, b], i) => step(s, i + 1, 0.6, 1.55 + i * 1.3, 6.5, h, b, { bodyH: 0.75 }));
  const sx = 7.65, sw = 2.4, gap = 0.3;
  stat(s, sx, 1.55, sw, 2.3, '4', 'insurance reports with Overview, Data and AI Analysis tabs', C.accent1, 48);
  stat(s, sx + sw + gap, 1.55, sw, 2.3, fmt(D.reports.find((r) => r.id === 'active-accounts').totalRecords), 'insured accounts in the demo dataset', C.accent2, 48);
  stat(s, sx, 4.15, sw, 2.3, '5', 'download formats: Excel, PDF, CSV, JSON and print', C.accent4, 48);
  stat(s, sx + sw + gap, 4.15, sw, 2.3, '177', 'automated tests: 91 API, 66 UI unit, 20 end-to-end', C.accent5, 48);
}

// ======================= 3. Architecture =======================
pres.addSection({ title: 'Architecture' });
{
  const s = contentSlide('Architecture', 'Architecture',
    'The browser talks only to the ASP.NET Core API over HTTPS with an HttpOnly session cookie. The API owns authentication, the report engine, analytics, AI and exports. EF Core issues parameterised SQL to SQL Server. Claude is optional and called only from the server; without a key a deterministic parser is used.');
  // Browser tier
  card(s, 0.6, 1.75, 3.0, 3.9, C.background2, 'Browser tier');
  text(s, 'Browser', { x: 0.85, y: 1.95, w: 2.5, h: 0.3, fontSize: 12, color: MUTED, name: 'browser label' });
  text(s, 'Angular 21 web app', { x: 0.85, y: 2.25, w: 2.6, h: 0.4, fontSize: 18, bold: true, color: C.text2, name: 'browser title' });
  s.addText([
    { text: 'Login and route guards', options: { bullet: true, breakLine: true } },
    { text: 'Dashboard and 4 reports', options: { bullet: true, breakLine: true } },
    { text: 'Interactive charts', options: { bullet: true, breakLine: true } },
    { text: 'AI assistant and voice', options: { bullet: true, breakLine: true } },
    { text: 'Columns and downloads', options: { bullet: true } },
  ], { isTextBox: true, x: 0.85, y: 2.8, w: 2.6, h: 2.6, fontSize: 14, color: C.text1, paraSpaceAfter: 6, margin: 0, valign: 'top', objectName: 'browser list' });
  // Arrow browser -> API
  s.addShape(pres.shapes.LINE, { x: 3.7, y: 3.7, w: 0.95, h: 0, line: { color: HEX.accent1, width: 2.5, endArrowType: 'triangle', beginArrowType: 'triangle' }, objectName: 'arrow browser-api' });
  text(s, 'HTTPS · JSON', { x: 3.6, y: 3.3, w: 1.15, h: 0.3, fontSize: 10, color: MUTED, align: 'center', name: 'arrow label 1' });
  text(s, 'session cookie', { x: 3.52, y: 3.85, w: 1.35, h: 0.3, fontSize: 10, color: MUTED, align: 'center', name: 'arrow label 1b' });
  // API tier
  card(s, 4.75, 1.45, 4.55, 4.5, 'EDE9FE', 'API tier');
  text(s, 'Server', { x: 5.0, y: 1.6, w: 4, h: 0.3, fontSize: 12, color: MUTED, name: 'api label' });
  text(s, 'ASP.NET Core 9 Web API', { x: 5.0, y: 1.9, w: 4.1, h: 0.4, fontSize: 18, bold: true, color: C.text2, name: 'api title' });
  const mods = [
    ['Authentication', 'cookie session, lockout, rate limits'],
    ['Report engine', 'validated structured queries'],
    ['Analytics and AI', 'KPIs, charts, AI analysis'],
    ['Exports', 'Excel, PDF, CSV, JSON, print'],
  ];
  mods.forEach(([h, b], i) => {
    const mx = 5.0 + (i % 2) * 2.1, my = 2.5 + Math.floor(i / 2) * 1.6;
    card(s, mx, my, 2.0, 1.4, 'FFFFFF', `module ${h}`);
    text(s, h, { x: mx + 0.15, y: my + 0.15, w: 1.75, h: 0.36, fontSize: 13, bold: true, color: C.accent1, name: `module ${h} title` });
    text(s, b, { x: mx + 0.15, y: my + 0.52, w: 1.75, h: 0.8, fontSize: 12, color: C.text1, name: `module ${h} body` });
  });
  // Arrows API -> data, API -> AI
  s.addShape(pres.shapes.LINE, { x: 9.38, y: 2.65, w: 0.75, h: 0, line: { color: HEX.accent2, width: 2.5, endArrowType: 'triangle' }, objectName: 'arrow api-db' });
  text(s, 'EF Core 9', { x: 9.3, y: 2.25, w: 0.95, h: 0.3, fontSize: 11, color: MUTED, align: 'center', name: 'arrow label 2' });
  s.addShape(pres.shapes.LINE, { x: 9.38, y: 4.75, w: 0.75, h: 0, line: { color: HEX.accent4, width: 2.5, endArrowType: 'triangle', dashType: 'dash' }, objectName: 'arrow api-ai' });
  text(s, 'optional', { x: 9.3, y: 4.35, w: 0.95, h: 0.3, fontSize: 11, color: MUTED, align: 'center', name: 'arrow label 3' });
  card(s, 10.2, 1.75, 2.53, 1.8, 'CCFBF1', 'Database');
  text(s, 'SQL Server', { x: 10.4, y: 1.95, w: 2.2, h: 0.4, fontSize: 16, bold: true, color: C.text2, name: 'db title' });
  text(s, 'ReportingDashboard database, 16 tables, parameterised queries', { x: 10.4, y: 2.4, w: 2.2, h: 1.0, fontSize: 12, color: C.text1, name: 'db body' });
  card(s, 10.2, 3.85, 2.53, 1.8, 'FEF3C7', 'Claude');
  text(s, 'Anthropic Claude', { x: 10.4, y: 4.05, w: 2.2, h: 0.4, fontSize: 16, bold: true, color: C.text2, name: 'ai title' });
  text(s, 'Key stays on the server; built-in demo parser when no key is set', { x: 10.4, y: 4.5, w: 2.2, h: 1.0, fontSize: 12, color: C.text1, name: 'ai body' });
  text(s, 'Delivered as one self-contained package (API + web app) and hosted in IIS, including under a sub-path such as /Reportinsights.',
    { x: 0.6, y: 6.15, w: 12.13, h: 0.62, fontSize: 14, color: C.text2, name: 'hosting note' });
}

// ======================= 4. Technology stack =======================
{
  const s = contentSlide('Architecture', 'Technology stack',
    'Mainstream, supported technology throughout. Exports use ClosedXML and PDFsharp/MigraDoc; tests use xUnit, Vitest and Playwright.');
  const cols = [
    ['Frontend', C.accent1, ['Angular 21 (standalone, signals)', 'Angular Material 21', 'Chart.js 4', 'Web Speech API for voice', 'Vitest unit tests']],
    ['Backend', C.accent5, ['ASP.NET Core 9 Web API', 'Cookie authentication', 'Lockout and rate limiting', 'Swagger / OpenAPI', 'xUnit integration tests']],
    ['Data and exports', C.accent2, ['SQL Server 2019', 'Entity Framework Core 9', 'ClosedXML for Excel', 'PDFsharp-MigraDoc for PDF', 'CSV, JSON and print']],
    ['AI and delivery', C.accent4, ['Anthropic Claude (C# SDK)', 'Deterministic demo parser', 'Playwright end-to-end tests', 'Self-contained Windows build', 'IIS hosting']],
  ];
  const w = 2.83, gap = 0.27;
  cols.forEach(([h, color, items], i) => {
    const x = 0.6 + i * (w + gap);
    card(s, x, 1.55, w, 4.6, C.background2, `stack ${h}`);
    s.addShape(pres.shapes.OVAL, { x: x + 0.25, y: 1.8, w: 0.45, h: 0.45, fill: { color }, line: { type: 'none' }, objectName: `stack dot ${h}` });
    text(s, h, { x: x + 0.25, y: 2.4, w: w - 0.45, h: 0.4, fontSize: 17, bold: true, color: C.text2, name: `stack ${h} title` });
    s.addText(items.map((t, j) => ({ text: t, options: { bullet: true, breakLine: j < items.length - 1 } })),
      { isTextBox: true, x: x + 0.25, y: 3.0, w: w - 0.45, h: 3.0, fontSize: 14, color: C.text1, paraSpaceAfter: 8, margin: 0, valign: 'top', objectName: `stack ${h} list` });
    fits(`stack ${h} list`, items.join('\n'), w - 0.45, 3.0, 14, 1.6);
  });
}

// ======================= 5. Login =======================
pres.addSection({ title: 'Experience' });
{
  const s = contentSlide('Experience', 'Modern AI-powered login page',
    'The left half is an illustrative, clearly labelled sample preview with subtle animation; the right half is a real sign-in form checked by the API. There is no self-registration or social login; password resets go through the administrator.');
  const h = shot(s, '01-login.png', 0.6, 1.5, 7.6, 'Login screenshot');
  caption(s, 'Sign-in page as served by the application', 0.6, 1.5 + h + 0.1, 7.6);
  const rows = [
    ['AI showcase', 'Animated sample KPIs, charts and AI insights, labelled as a sample preview.'],
    ['Real sign-in', 'Email or user name and password, checked by the API; one generic error.'],
    ['Helpful form', 'Validation, show / hide password, caps-lock hint and Remember me for 14 days.'],
    ['Forgot password', 'Explains admin-handled resets with a pre-filled email to the admin.'],
    ['Responsive', 'Desktop to phone, keyboard friendly, respects reduced-motion settings.'],
  ];
  rows.forEach(([hd, b], i) => {
    const y = 1.5 + i * 1.0;
    text(s, hd, { x: 8.6, y, w: 4.13, h: 0.36, fontSize: 15, bold: true, color: C.accent1, name: `login ${hd}` });
    text(s, b, { x: 8.6, y: y + 0.36, w: 4.13, h: 0.6, fontSize: 13, name: `login ${hd} body` });
  });
}

// ======================= 6. Dashboard =======================
{
  const s = contentSlide('Experience', 'Main dashboard and KPI overview',
    'Every KPI card opens its report with the matching filter already applied. Figures are live values from the demo dataset.');
  const tiles = [
    ['Insurance default records', C.accent3], ['Active accounts', C.accent2], ['Compliant vendors', C.accent2], ['Non-compliant vendors', C.accent3], ['Waived deficiencies', C.accent5],
  ];
  const tw = 2.27, tg = 0.195;
  tiles.forEach(([label, color], i) => stat(s, 0.6 + i * (tw + tg), 1.45, tw, 1.35, fmt(card$[label]), label, color, 28));
  shot(s, '02-dashboard.png', 0.6, 3.05, 6.85, 'Dashboard screenshot');
  const pts = [
    'Each KPI card opens its report with the matching filter',
    '12-month trends: defaults, account activations, waivers and compliance rate',
    'Business-unit statistics with click-through to records',
    'Recently accessed and generated reports, plus recommendations',
  ];
  s.addText(pts.map((t, j) => ({ text: t, options: { bullet: true, breakLine: j < pts.length - 1 } })),
    { isTextBox: true, x: 7.9, y: 3.1, w: 4.83, h: 3.7, fontSize: 15, color: C.text1, paraSpaceAfter: 12, margin: 0, valign: 'top', objectName: 'dashboard points' });
  fits('dashboard points', pts.join('\n'), 4.83, 3.7, 15, 1.7);
}

// ======================= 7-10. Reports =======================
pres.addSection({ title: 'Insurance reports' });
const reportSlides = [
  { id: 'insurance-default', title: 'Insurance Default Report', file: '04-report-insurance-default.png', a: D.defaults,
    lead: 'Insureds in default past their notice period, with each outstanding deficiency, producer and waiver status.',
    rule: 'Accounts in status ACC whose notice period has passed (today ≥ status date + NCNS notice days for the vendor type). One row per outstanding deficiency; marked Waived while a waiver is in effect.',
    kpis: [['Default records'], ['Insureds in default'], ['Open major deficiencies'], ['In default 90+ days']],
    charts: '6 charts: insurance type, status, monthly trend, business unit, carrier, top insureds' },
  { id: 'active-accounts', title: 'Active Account Report', file: '04-report-active-accounts.png', a: D.accounts, right: true,
    lead: 'Insured vendor accounts with account status, customer, business unit, producer and compliance.',
    rule: 'All insured accounts with their legacy status: blank = Active, ACC = Default, RFR = Referral, PND = Pending, ARC/CRP = Inactive. Active accounts are those not ARC/CRP.',
    kpis: [['Active accounts'], ['Total accounts'], ['In default'], ['Activated this month']],
    charts: '4 charts: business unit, account status, monthly activations, customer' },
  { id: 'compliance', title: 'Compliance Report', file: '04-report-compliance.png', a: D.compliance,
    lead: 'Vendor insurance compliance for active accounts: outstanding and waived deficiencies, certificate expirations and risk.',
    rule: 'Active accounts (not ARC/CRP). A vendor is Non-Compliant when it has at least one Major deficiency that is not currently waived; waived deficiencies are suppressed.',
    kpis: [['Compliance rate', '%'], ['Compliant vendors'], ['Non-compliant vendors'], ['Certificates expiring ≤ 30 days']],
    charts: '5 charts: distribution, business unit, monthly rate, deficiency category, top vendors' },
  { id: 'waived-deficiencies', title: 'Waived Deficiency Report', file: '04-report-waived-deficiencies.png', a: D.waivers, right: true,
    lead: 'Deficiency waivers: vendor, deficiency, waiver period, reason code, authoriser and remarks.',
    rule: 'All deficiency waivers. A waiver is Active between its effective and expiry dates, Future before it starts and Expired after it ends.',
    kpis: [['Total waived deficiencies'], ['Active waivers'], ['Expired waivers'], ['Expiring ≤ 30 days']],
    charts: '5 charts: business unit, category, monthly trend, top vendors, waiver status' },
];
for (const r of reportSlides) {
  const s = contentSlide('Insurance reports', r.title,
    `${r.lead} Selection rule: ${r.rule} Charts: ${r.a.charts.map((c) => c.title).join('; ')}. KPI and chart clicks filter the report.`);
  text(s, r.lead, { x: 0.6, y: 1.1, w: 12.13, h: 0.36, fontSize: 14, color: MUTED, name: `${r.id} lead` });
  const shotX = r.right ? 5.33 : 0.6, panelX = r.right ? 0.6 : 8.4, panelW = 4.33;
  const h = shot(s, r.file, shotX, 1.7, 7.4, `${r.title} screenshot`);
  caption(s, 'Overview tab: KPI cards and charts are clickable filters', shotX, 1.7 + h + 0.08, 7.4);
  text(s, 'Selection rule', { x: panelX, y: 1.7, w: panelW, h: 0.36, fontSize: 15, bold: true, color: C.accent1, name: `${r.id} rule head` });
  text(s, r.rule, { x: panelX, y: 2.08, w: panelW, h: 1.3, fontSize: 12, name: `${r.id} rule` });
  text(s, 'Live KPIs (demo data)', { x: panelX, y: 3.45, w: panelW, h: 0.36, fontSize: 15, bold: true, color: C.accent1, name: `${r.id} kpi head` });
  r.kpis.forEach(([label, unit], i) => {
    const v = kpi(r.a, label);
    const x = panelX + (i % 2) * 2.235, y = 3.85 + Math.floor(i / 2) * 1.28;
    stat(s, x, y, 2.095, 1.2, unit === '%' ? `${v}%` : fmt(v), label, i === 0 ? C.accent1 : C.text2, 22);
  });
  text(s, r.charts, { x: panelX, y: 6.42, w: panelW, h: 0.52, fontSize: 11, color: MUTED, name: `${r.id} charts` });
}

// ======================= 11. Analytics =======================
pres.addSection({ title: 'Analytics and AI' });
{
  const s = contentSlide('Analytics and AI', 'Analytics that drill down to the records',
    'Both charts are drawn from live API data of the demo dataset. In the application every chart point carries its own filter, so a click opens exactly the matching records.');
  const labels = D.dashboard.trendLabels;
  const series = D.dashboard.monthlyTrends.filter((t) => t.format === 'number').map((t) => ({ name: t.name, labels, values: t.values }));
  inBounds('trend chart', 0.6, 1.45, 7.4, 4.9);
  s.addChart(pres.charts.LINE, series, {
    x: 0.6, y: 1.45, w: 7.4, h: 4.9, objectName: 'Monthly trends chart',
    showTitle: true, title: 'Monthly activity, last 12 months', titleFontSize: 14, titleColor: HEX.dk2, titleFontFace: '+mj-lt',
    chartColors: [HEX.accent3, HEX.accent1, HEX.accent2], lineSize: 2.5, lineDataSymbol: 'circle', lineDataSymbolSize: 6,
    showLegend: true, legendPos: 'b', legendFontSize: 11, legendFontFace: '+mn-lt', legendColor: '374151',
    catAxisLabelColor: '6B7280', valAxisLabelColor: '6B7280', catAxisLabelFontSize: 10, valAxisLabelFontSize: 10, catAxisLabelFontFace: '+mn-lt', valAxisLabelFontFace: '+mn-lt',
    valGridLine: { color: 'E5E7EB', size: 0.75 }, catGridLine: { style: 'none' },
  });
  const donut = D.compliance.charts.find((c) => c.title === 'Compliance distribution');
  inBounds('donut chart', 8.35, 1.45, 4.38, 3.4);
  s.addChart(pres.charts.DOUGHNUT, [{ name: 'Vendors', labels: donut.points.map((p) => p.label), values: donut.points.map((p) => p.values[0]) }], {
    x: 8.35, y: 1.45, w: 4.38, h: 3.4, objectName: 'Compliance donut',
    showTitle: true, title: 'Compliance distribution (vendors)', titleFontSize: 14, titleColor: HEX.dk2, titleFontFace: '+mj-lt',
    chartColors: [HEX.accent2, HEX.accent3], holeSize: 55, showValue: true, showPercent: false, dataLabelColor: 'FFFFFF', dataLabelFontSize: 12, dataLabelFontFace: '+mn-lt',
    showLegend: true, legendPos: 'b', legendFontSize: 11, legendFontFace: '+mn-lt', legendColor: '374151',
  });
  text(s, 'Click a slice, bar, point or KPI and the report jumps to the matching records, with the filter shown as a chip that can be undone.',
    { x: 8.35, y: 5.05, w: 4.38, h: 1.3, fontSize: 14, color: C.text2, name: 'drill note' });
}

// ======================= 12. Business units =======================
{
  const s = contentSlide('Analytics and AI', 'Compliance by business unit',
    'Compliance rate per business unit from the live dashboard API. Quick filters such as Business unit update KPIs, charts, data and AI analysis together.');
  const bus = [...D.dashboard.businessUnits].sort((a, b) => a.complianceRate - b.complianceRate);
  inBounds('bu chart', 0.6, 1.45, 7.3, 5.35);
  s.addChart(pres.charts.BAR, [{ name: 'Compliance rate %', labels: bus.map((b) => b.businessUnit), values: bus.map((b) => b.complianceRate) }], {
    x: 0.6, y: 1.45, w: 7.3, h: 5.35, barDir: 'bar', objectName: 'Business unit compliance chart',
    showTitle: true, title: 'Compliance rate by business unit (%)', titleFontSize: 14, titleColor: HEX.dk2, titleFontFace: '+mj-lt',
    chartColors: [HEX.accent2], showValue: true, dataLabelPosition: 'outEnd', dataLabelFontSize: 10, dataLabelColor: '374151', dataLabelFontFace: '+mn-lt', dataLabelFormatCode: '0.0',
    showLegend: false, catAxisLabelColor: '374151', valAxisLabelColor: '6B7280', catAxisLabelFontSize: 10, valAxisLabelFontSize: 10, catAxisLabelFontFace: '+mn-lt', valAxisLabelFontFace: '+mn-lt',
    valAxisMinVal: 0, valAxisMaxVal: 100, valGridLine: { color: 'E5E7EB', size: 0.75 }, catGridLine: { style: 'none' }, barGapWidthPct: 60,
  });
  const hi = bus[bus.length - 1], lo = bus[0];
  stat(s, 8.3, 1.45, 2.1, 1.35, `${hi.complianceRate}%`, `highest: ${hi.businessUnit}`, C.accent2, 24);
  stat(s, 10.63, 1.45, 2.1, 1.35, `${lo.complianceRate}%`, `lowest: ${lo.businessUnit}`, C.accent3, 24);
  const h = shot(s, '07-filtered-overview.png', 8.3, 3.05, 4.43, 'Filtered overview screenshot');
  caption(s, 'Business unit filter applied: every section updates', 8.3, 3.05 + h + 0.08, 4.43);
  text(s, 'Filters are shown as chips and apply to the KPIs, charts, data grid, AI analysis and downloads alike.',
    { x: 8.3, y: 5.9, w: 4.43, h: 0.9, fontSize: 13, color: C.text2, name: 'filter note' });
}

// ======================= 13. AI assistant =======================
{
  const s = contentSlide('Analytics and AI', 'AI assistant and natural-language search',
    'Requests become structured queries that the server validates before running them; the AI never writes SQL. The deck and the demo show demo mode because no Anthropic API key is configured on this server.');
  const steps = [
    ['Ask in plain English', '"Find non-compliant vendors in Construction Services"'],
    ['AI builds a structured query', 'Claude when an API key is configured, otherwise the built-in demo parser.'],
    ['The server validates it', 'Only known reports, columns and operators; values are parameterised; no AI-written SQL.'],
    ['Results, charts and follow-ups', '"only the ones in ...", compare business units, summarise the open report.'],
  ];
  steps.forEach(([h, b], i) => step(s, i + 1, 0.6, 1.5 + i * 1.12, 4.6, h, b, { bodyH: 0.75, bodySize: 13, headSize: 15 }));
  card(s, 0.6, 6.0, 4.6, 0.85, 'FEF3C7', 'demo mode note');
  text(s, 'Shown in demo mode: no Anthropic key is configured, so the built-in parser reads requests. All data still comes from the database.',
    { x: 0.75, y: 6.06, w: 4.3, h: 0.75, fontSize: 11, color: '92400E', name: 'demo mode text' });
  const h = shot(s, '10-ai-assistant.png', 5.55, 1.5, 7.18, 'AI assistant screenshot');
  caption(s, 'AI assistant answering with 75 matching records from the Compliance Report', 5.55, 1.5 + h + 0.08, 7.18);
}

// ======================= 14. AI analysis =======================
{
  const s = contentSlide('Analytics and AI', 'AI analysis on every report',
    'The AI Analysis tab summarises exactly the filtered records the report shows, stating how many records it is based on. Follow-up questions refine the current view.');
  const h = shot(s, '06-ai-analysis.png', 0.6, 1.5, 7.6, 'AI analysis screenshot');
  caption(s, 'Compliance Report, AI Analysis tab', 0.6, 1.5 + h + 0.08, 7.6);
  const items = [
    ['Executive summary', 'What the filtered records show, with the record count it is based on.'],
    ['Findings and risk indicators', 'Concentrations, expiring certificates and outliers.'],
    ['Recommendations', 'Practical next steps grounded in the same data.'],
    ['Follow-up questions', 'Ask about the open report, e.g. "only major deficiencies".'],
  ];
  items.forEach(([hd, b], i) => {
    const y = 1.5 + i * 1.28;
    card(s, 8.55, y, 4.18, 1.13, C.background2, `analysis ${hd}`);
    text(s, hd, { x: 8.75, y: y + 0.1, w: 3.8, h: 0.36, fontSize: 15, bold: true, color: C.accent1, name: `analysis ${hd} head` });
    text(s, b, { x: 8.75, y: y + 0.46, w: 3.8, h: 0.6, fontSize: 12, name: `analysis ${hd} body` });
  });
}

// ======================= 15. Voice =======================
{
  const s = contentSlide('Analytics and AI', 'Voice search',
    'Voice search uses the browser speech recognition (Edge or Chrome). Only the recognised text is sent to the server. The demo video types into the recognised-text box because an automated screen recording cannot capture speech.');
  const h = shot(s, '11-voice-search.png', 0.6, 1.5, 7.0, 'Voice search screenshot');
  caption(s, 'Voice Search page with language choice and editable recognised text', 0.6, 1.5 + h + 0.08, 7.0);
  const steps = [
    ['Tap the microphone and speak', 'Choose the recognition language; works from the top bar too.'],
    ['Recognised in the browser', 'Web Speech API in Edge or Chrome; audio never reaches the server.'],
    ['Review or edit the text', 'Correct any misheard words before searching.'],
    ['Search with AI', 'Runs through the same validated query path as typed questions.'],
  ];
  steps.forEach(([hd, b], i) => step(s, i + 1, 7.95, 1.5 + i * 1.08, 4.78, hd, b, { bodyH: 0.62, headSize: 15, bodySize: 12 }));
  card(s, 7.95, 5.9, 4.78, 0.95, 'FEF3C7', 'voice limitation');
  text(s, 'Needs a microphone and a browser with speech recognition. The demo video types the request instead of speaking it.',
    { x: 8.1, y: 5.98, w: 4.48, h: 0.8, fontSize: 11, color: '92400E', name: 'voice limitation text' });
}

// ======================= 16. Columns & filters =======================
pres.addSection({ title: 'Data and exports' });
{
  const s = contentSlide('Data and exports', 'Dynamic columns, filtering and sorting',
    'Column layouts are saved per user and per report on the server. The same layout drives on-screen grids and downloads.');
  const tiles = [
    ['Show / hide columns', 'Pick from every report column'],
    ['Drag to reorder', 'In the grid or the column panel'],
    ['Resize and auto-fit', 'Drag edges or double-click'],
    ['Saved per user', 'Restored on every visit'],
    ['Quick and advanced filters', 'Business unit, dates, status, any column'],
    ['Multi-column sort', 'Shift+click, with paging'],
  ];
  const tw = 2.3, th = 1.42, gx = 0.25, gy = 0.25;
  tiles.forEach(([hd, b], i) => {
    const x = 0.6 + (i % 2) * (tw + gx), y = 1.5 + Math.floor(i / 2) * (th + gy);
    card(s, x, y, tw, th, C.background2, `tile ${hd}`);
    text(s, hd, { x: x + 0.18, y: y + 0.15, w: tw - 0.36, h: 0.62, fontSize: 15, bold: true, color: C.accent1, name: `tile ${hd} head` });
    text(s, b, { x: x + 0.18, y: y + 0.8, w: tw - 0.36, h: 0.55, fontSize: 12, name: `tile ${hd} body` });
  });
  const h = shot(s, '08-column-manager.png', 5.65, 1.5, 7.08, 'Column manager screenshot');
  caption(s, 'Column panel on the Active Account Report', 5.65, 1.5 + h + 0.08, 7.08);
  text(s, 'Grid data: 432 accounts, 25 rows per page, sorted and filtered on the server.',
    { x: 5.65, y: 5.8, w: 7.08, h: 0.55, fontSize: 13, color: C.text2, name: 'grid note' });
}

// ======================= 17. Exports =======================
{
  const s = contentSlide('Data and exports', 'Excel, PDF and CSV exports',
    'Two kinds of download from every report: the report data, and the report analytics (KPIs, charts and AI observations together with the data). Both respect the current filters, sort, column order and widths.');
  const h = shot(s, '09-export-menu.png', 0.6, 1.5, 6.9, 'Export menu screenshot');
  caption(s, 'Download menu: report data and report analytics', 0.6, 1.5 + h + 0.08, 6.9);
  const hdr = (t) => ({ text: t, options: { bold: true, color: 'FFFFFF', fill: { color: HEX.dk2 } } });
  const rows = [
    [hdr('Format'), hdr('Report data'), hdr('Report analytics')],
    ['Excel', 'Filtered rows with your columns and widths', 'Summary, Analytics and AI Observations sheets, plus the data'],
    ['PDF', 'Formatted table', 'KPIs, charts and AI observations'],
    ['CSV', 'Rows, safe against formula injection', 'KPIs, chart values and AI analysis, plus the data'],
    ['JSON / print', 'Raw rows / printable page', 'Printable analytics page'],
  ];
  inBounds('export table', 7.85, 1.5, 4.88, 3.9);
  s.addTable(rows, { x: 7.85, y: 1.5, w: 4.88, colW: [1.1, 1.89, 1.89], fontSize: 12, color: HEX.dk1, valign: 'middle',
    border: { type: 'solid', pt: 0.75, color: 'E5E7EB' }, rowH: [0.45, 0.85, 0.65, 0.75, 0.65], margin: 0.08, objectName: 'export formats table' });
  text(s, 'Every download follows the current filters, sort, column order and widths, and is recorded in Report History.',
    { x: 7.85, y: 5.6, w: 4.88, h: 0.8, fontSize: 13, color: C.text2, name: 'export note' });
}

// ======================= 18. Security =======================
pres.addSection({ title: 'Security and delivery' });
{
  const s = contentSlide('Security and delivery', 'Security and authentication',
    'Authentication is real and tested against the API: hashed passwords, encrypted HttpOnly session cookie, lockout and rate limiting, and authorization on every endpoint.');
  const items = [
    ['Hashed passwords', 'PBKDF2 with a per-user salt (ASP.NET Core Identity hasher); never stored in plain text.'],
    ['Secure session', 'Encrypted HttpOnly, SameSite=Strict cookie; Secure over HTTPS; 8-hour sliding expiry.'],
    ['Brute-force protection', 'Lockout after 5 failed attempts for 15 minutes, plus a per-IP sign-in rate limit.'],
    ['Protected everywhere', 'Every API endpoint requires a session; UI routes are guarded; reset is admin-only.'],
    ['No user enumeration', 'Same message for unknown users and wrong passwords; unknown users still get a hash check.'],
    ['Safe AI', 'AI output is a structured query validated on the server; the API key never reaches the browser.'],
  ];
  const w = 3.88, h = 2.3, gx = 0.245, gy = 0.3;
  items.forEach(([hd, b], i) => {
    const x = 0.6 + (i % 3) * (w + gx), y = 1.55 + Math.floor(i / 3) * (h + gy);
    card(s, x, y, w, h, C.background2, `security ${hd}`);
    badge(s, i + 1, x + 0.25, y + 0.25, 0.5, i % 2 ? C.accent2 : C.accent1);
    text(s, hd, { x: x + 0.95, y: y + 0.3, w: w - 1.15, h: 0.4, fontSize: 16, bold: true, color: C.text2, name: `security ${hd} head` });
    text(s, b, { x: x + 0.25, y: y + 0.95, w: w - 0.5, h: 1.2, fontSize: 14, name: `security ${hd} body` });
  });
}

// ======================= 19. Workflow =======================
{
  const s = contentSlide('Security and delivery', 'End-to-end workflow',
    'A typical session from sign-in to a shared download. Each thumbnail is a real screen from the application.');
  const steps = [
    ['Sign in', 'Secure session', '01-login.png'],
    ['Dashboard', 'KPIs and trends', '02-dashboard.png'],
    ['Open a report', 'One of four', '04-report-compliance.png'],
    ['Drill down', 'Filters everywhere', '07-filtered-overview.png'],
    ['Ask AI or speak', 'Plain English', '10-ai-assistant.png'],
    ['Export and share', 'Excel, PDF, CSV', '09-export-menu.png'],
  ];
  const w = 1.9, gap = 0.146;
  steps.forEach(([hd, b, file], i) => {
    const x = 0.6 + i * (w + gap);
    badge(s, i + 1, x + (w - 0.6) / 2, 1.6, 0.6, i % 2 ? C.accent2 : C.accent1);
    if (i < steps.length - 1) s.addShape(pres.shapes.LINE, { x: x + (w + 0.6) / 2 + 0.08, y: 1.9, w: w + gap - 0.76, h: 0, line: { color: 'C4B5FD', width: 2, endArrowType: 'triangle' }, objectName: `flow arrow ${i + 1}` });
    text(s, hd, { x, y: 2.4, w, h: 0.4, fontSize: 15, bold: true, color: C.text2, align: 'center', name: `flow ${hd}` });
    text(s, b, { x, y: 2.82, w, h: 0.35, fontSize: 12, color: MUTED, align: 'center', name: `flow ${hd} sub` });
    shot(s, file, x, 3.45, w, `flow thumb ${hd}`);
  });
  text(s, 'Every step uses the same filters and permissions: what you see on screen is what the AI analyses and what you download.',
    { x: 0.6, y: 5.0, w: 12.13, h: 0.7, fontSize: 16, color: C.text2, align: 'center', name: 'workflow note' });
}

// ======================= 20. Quality & deployment =======================
{
  const s = contentSlide('Security and delivery', 'Quality and deployment',
    'Test counts are from the project test suites. The packaged build is self-contained and was smoke-tested in Production mode, including under the /Reportinsights sub-path.');
  inBounds('tests chart', 0.6, 1.45, 5.6, 5.1);
  s.addChart(pres.charts.BAR, [{ name: 'Tests', labels: ['API (xUnit)', 'UI unit (Vitest)', 'End-to-end (Playwright)'], values: [91, 66, 20] }], {
    x: 0.6, y: 1.45, w: 5.6, h: 5.1, barDir: 'col', objectName: 'Test suite chart',
    showTitle: true, title: 'Automated tests by suite (177 in total)', titleFontSize: 14, titleColor: HEX.dk2, titleFontFace: '+mj-lt',
    chartColors: [HEX.accent1], showValue: true, dataLabelPosition: 'outEnd', dataLabelFontSize: 12, dataLabelColor: '374151', dataLabelFontFace: '+mn-lt',
    showLegend: false, catAxisLabelColor: '374151', valAxisLabelColor: '6B7280', catAxisLabelFontSize: 11, valAxisLabelFontSize: 10, catAxisLabelFontFace: '+mn-lt', valAxisLabelFontFace: '+mn-lt',
    valGridLine: { color: 'E5E7EB', size: 0.75 }, catGridLine: { style: 'none' }, barGapWidthPct: 70,
  });
  const rows = [
    ['One self-contained package', 'build.cmd produces the API and web app in one folder and a zip; no separate .NET runtime install.'],
    ['IIS-ready', 'Needs the ASP.NET Core Hosting Bundle; web.config with startup logging; runs under a sub-path such as /Reportinsights.'],
    ['SQL Server', 'The database is created and migrated on first start, then seeded with demo data.'],
    ['Smoke-tested build', 'Sign-in, protected routes, deep links, grid layout, dashboard data and no console errors.'],
  ];
  rows.forEach(([hd, b], i) => step(s, i + 1, 6.6, 1.55 + i * 1.25, 6.13, hd, b, { bodyH: 0.75, bodySize: 13 }));
}

// ======================= 21. Conclusion =======================
pres.addSection({ title: 'Conclusion' });
{
  const s = pres.addSlide({ masterName: 'DARK_TITLE', sectionTitle: 'Conclusion' });
  s.addText('Key benefits', { placeholder: 'title' });
  s.addText('From legacy data to actionable answers', { placeholder: 'body' });
  const items = [
    ['One place for insurance risk', 'Defaults, accounts, compliance and waivers with consistent filters.'],
    ['Faster answers', 'Typed or spoken questions become validated queries in seconds.'],
    ['Numbers you can trust', 'Existing business rules; every figure traced to database rows.'],
    ['Ready to share', 'Excel, PDF and CSV downloads that match the screen.'],
  ];
  const w = 2.6, h = 1.95;
  items.forEach(([hd, b], i) => {
    const x = 7.4 + (i % 2) * (w + 0.25), y = 1.55 + Math.floor(i / 2) * (h + 0.25);
    card(s, x, y, w, h, '2E2A6B', `benefit ${hd}`);
    text(s, hd, { x: x + 0.2, y: y + 0.18, w: w - 0.4, h: 0.62, fontSize: 16, bold: true, color: 'C4B5FD', name: `benefit ${hd} head` });
    text(s, b, { x: x + 0.2, y: y + 0.82, w: w - 0.4, h: 1.05, fontSize: 13, color: 'FFFFFF', name: `benefit ${hd} body` });
  });
  text(s, 'Next steps: configure the Anthropic API key for live Claude answers, then roll out to UAT users.',
    { x: 0.8, y: 4.3, w: 6.2, h: 0.9, fontSize: 16, color: 'C4B5FD', name: 'next steps' });
  s.addNotes('Recap of the value delivered. Live Claude answers need an Anthropic API key on the server; until then the deterministic demo parser is used and is clearly labelled in the application.');
}

(async () => {
  if (problems.length) { console.log('LAYOUT PROBLEMS:\n' + problems.join('\n')); process.exitCode = 1; return; }
  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  console.log('written', OUT);
})();
